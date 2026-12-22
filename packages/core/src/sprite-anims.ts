/* =====================================================================
 * Sprite animations (spec 10.7, Sprite-animationer): templates in JavaScript and Python that make the frames of an
 * animation for a sprite block of an Assembler project. The Inspector's Script gives a sprite block one of them (it is
 * added to the project), and the block's lines are then the sprites it makes, as many as its input frames says. Five
 * draw their own pictures (a spinning star, a bouncing ball, an explosion, a turning cube, a walking figure); four move
 * the sprites of the source they are given (turned round, zoomed, flipped over, dissolving): the sprite drawn in the
 * block, which the Inspector keeps as the block's label with _base after it (asmGfxWrap), else a ship of their own.
 * The five that draw can go on with the sprites a script before them made, in a block whose scripts run in series
 * (spec 10.7, Skript i serie): their input before takes them, and join says how their own are joined with them
 * (drawn over them, cut out of them, or after them). Two make no frames of their own: anim_invert EORs each sprite of
 * the source with a mask of two bytes, and anim_mask puts a sprite of the source together with a mask that is a sprite
 * itself (and, or, xor).
 * They are in the template lists too (script-templates-js.ts, -py.ts), last, the Python ones the JavaScript ones
 * written in Python, one for one, with the same chance (Lehmer's, as the ZX81 had it) so that a seed makes the same
 * sprites in both.
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';
import { animTemplate, CHANCE, code, type Code } from './anim-kit';

/** what every animation's comment says first */
const MADE = [
  'A sprite animation for a sprite block of an Assembler project: the',
  'Inspector\'s Script (under the block\'s Type) gives the block this script,',
  'and the block\'s lines are then the sprites it makes, as many as frames',
  'says, under the block\'s label; count is a constant of how many there',
  'are. An input changed in the Inspector makes the block again.',
];
/** and what the ones that move a sprite of the source say of it */
const MOVED = [
  'source is the sprites it starts from: a label of a sprite block of the',
  'source. Given a block with a sprite drawn in it, the Inspector keeps that',
  'sprite as the block\'s label with _base after it (ship_base) and gives it',
  'here: draw in it and Run. With none it moves the ship drawn below.',
  'Several sprites take turns, a frame each. multicolor: they are',
  'multicolour sprites, 12 pixels a row, two bits each.',
];
/** the same for one that gives a sprite for each sprite of the source (it has no frames) */
const MADE_EACH = [
  'A script for a sprite block of an Assembler project: the Inspector\'s',
  'Script (under the block\'s Type) gives the block this script, and the',
  'block\'s lines are then the sprites it makes, one for each sprite of the',
  'source, under the block\'s label; count is a constant of how many there',
  'are. An input changed in the Inspector makes the block again.',
];
const MOVED_EACH = [
  'source is the sprites it starts from: the ones a script before this one',
  'made, when the block runs its scripts in series (Then, under the script\'s',
  'inputs), or a label of a sprite block of the source. Given a block with a',
  'sprite drawn in it, the Inspector keeps that sprite as the block\'s label',
  'with _base after it (ship_base) and gives it here: draw in it and Run.',
  'With none it starts from the ship drawn below. multicolor: they are',
  'multicolour sprites, 12 pixels a row, two bits each.',
];
/** what the ones that draw their own pictures say of the sprites a script before them made */
const JOINED = [
  'before is sprites to join its own with: the ones a script before this one',
  'made, when the block runs its scripts in series (Then, under the script\'s',
  'inputs), or a label of a sprite block of the source. join says how: over',
  '(its own drawn over them, a frame each; theirs take turns when they are',
  'fewer), cut (its own cut out of them) or after (its frames after theirs).',
  'With none given, its own alone.',
];
/** the end of what a run prints when no block ran it */
const NOTE = ': a sprite block given this script in the Inspector writes them into the source';

/** the ship the ones that move a sprite draw when the source gives none: the left half of each row, the right half
 *  its mirror */
const SHIP_HALF = [
  '...........#', '...........#', '..........##', '..........##', '.........###', '.........##.', '........###.',
  '........####', '.......#####', '.......#####', '......######', '.....#######', '....########', '...######..#',
  '..######...#', '.######....#', '.#####.....#', '.####.....##', '.###.....###', '.........##.', '........##..',
];
const SHIP = SHIP_HALF.map(h => h + [...h].reverse().join(''));

/** the declarations of the outputs every animation has */
const OUTS = [
  '// @out sprites:    sprite[frames] // the sprites, under the block\'s label',
  '// @out count:      number         // how many there are, as a constant',
];
/** the outputs of the ones that draw their own pictures: as many sprites as frames says, and those of a script before
 *  it when they are joined after them */
const DRAWN_OUTS = [
  '// @out sprites:    sprite[]       // the sprites, under the block\'s label',
  '// @out count:      number         // how many there are, as a constant',
];
/** and their inputs for the sprites a script before them made (a series) */
const JOIN_INS = [
  '// @in  before:     sprite[] = []  // sprites to join its own with: the ones a script before this one made, in a series (Then), or a label of a sprite block; none: its own alone',
  '// @in  join:       text of over|cut|after = "over"  // how its own are joined with them: over (drawn over them, a frame each), cut (cut out of them) or after (its frames after theirs)',
];
/** and of the inputs of the ones that move a sprite of the source */
const SOURCE_INS = [
  '// @in  source:     sprite[] = []  // the sprites to start from: a label of a sprite block (the Inspector gives the one drawn in the block, kept as label_base); none: a ship',
  '// @in  multicolor: bool = false   // they are multicolour sprites (12 pixels a row, two bits each)',
];

/* ---- the drawing every animation that draws its own pictures has ---- */

const DRAW: Record<Code, string[]> = {
  js: code(`
const W = 24, H = 21;
const sprite = () => Array.from({ length: H }, () => new Array(W).fill(0));
const plot = (s, x, y, c = 1) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && x < W && y >= 0 && y < H) s[y][x] = c;
};
const line = (s, x0, y0, x1, y1, c = 1) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) plot(s, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
};
// every pixel whose middle is inside a shape: inside(x, y) says so of a point
const fill = (s, inside, c = 1) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x + 0.5, y + 0.5)) s[y][x] = c;
};
// a sprite as its rows of pixels, as the block takes them: . not set, # set
const rows = s => s.map(r => r.map(v => (v ? "#" : ".")).join(""));
// the sprites joined with the ones a script before this one made (the input before: a block whose scripts run in
// series), as the input join says; with none before it they are as they are
const joined = sprites => {
  const { before, join } = block.inputs;
  if (!before.length) return sprites;
  if (join !== "over" && join !== "cut" && join !== "after") throw new Error('join: "over", "cut" or "after"');
  // theirs as rows of pixels (a sprite's bytes: 3 a row, the first pixel the highest bit)
  const theirs = before.map(b => Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => ((b[3 * y + (x >> 3)] >> (7 - (x & 7))) & 1 ? "#" : ".")).join("")));
  if (join === "after") return [...theirs, ...sprites];
  // a frame each: theirs take turns when they are fewer
  return sprites.map((mine, f) => mine.map((row, y) => [...row].map((p, x) => {
    const q = theirs[f % theirs.length][y][x];
    return (join === "over" ? p === "#" || q === "#" : q === "#" && p !== "#") ? "#" : ".";
  }).join("")));
};`),
  py: code(`
import math

W, H = 24, 21

def sprite():
    return [[0] * W for _ in range(H)]

def plot(s, x, y, c=1):
    x, y = math.floor(x), math.floor(y)
    if 0 <= x < W and 0 <= y < H:
        s[y][x] = c

def line(s, x0, y0, x1, y1, c=1):
    n = max(1, math.ceil(max(abs(x1 - x0), abs(y1 - y0))))
    for i in range(n + 1):
        plot(s, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c)

# every pixel whose middle is inside a shape: inside(x, y) says so of a point
def fill(s, inside, c=1):
    for y in range(H):
        for x in range(W):
            if inside(x + 0.5, y + 0.5):
                s[y][x] = c

# a sprite as its rows of pixels, as the block takes them: . not set, # set
def rows(s):
    return ["".join("#" if v else "." for v in r) for r in s]

# the sprites joined with the ones a script before this one made (the input before: a block whose scripts run in
# series), as the input join says; with none before it they are as they are
def joined(sprites):
    before, join = [list(b) for b in block.inputs.before], block.inputs.join
    if not before:
        return sprites
    if join not in ("over", "cut", "after"):
        raise ValueError('join: "over", "cut" or "after"')
    # theirs as rows of pixels (a sprite's bytes: 3 a row, the first pixel the highest bit)
    theirs = [["".join("#" if (b[3 * y + (x >> 3)] >> (7 - (x & 7))) & 1 else "." for x in range(W)) for y in range(H)] for b in before]
    if join == "after":
        return theirs + sprites
    # a frame each: theirs take turns when they are fewer
    out = []
    for f, mine in enumerate(sprites):
        other = theirs[f % len(theirs)]
        if join == "over":
            out.append(["".join("#" if p == "#" or q == "#" else "." for p, q in zip(row, other[y])) for y, row in enumerate(mine)])
        else:
            out.append(["".join("#" if q == "#" and p != "#" else "." for p, q in zip(row, other[y])) for y, row in enumerate(mine)])
    return out`),
};

/* ---- the pictures the ones that move a sprite start from ---- */

const SHIP_JS = ['const SHIP = [', ...SHIP.map(r => `  "${r}",`), '];'];
const SHIP_PY = ['SHIP = [', ...SHIP.map(r => `    "${r}",`), ']'];
const MOVE: Record<Code, string[]> = {
  js: [...code(`
const { source, multicolor } = block.inputs;
const W = multicolor ? 12 : 24, H = 21, wide = multicolor ? 2 : 1;   // a multicolour pixel is two wide
// a sprite's 63 bytes as rows of pixels: 0 or 1 (multicolour: 0 to 3)
const pixelsOf = bytes => Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => (multicolor
  ? (bytes[3 * y + (x >> 2)] >> (6 - 2 * (x & 3))) & 3
  : (bytes[3 * y + (x >> 3)] >> (7 - (x & 7))) & 1)));
// the ship, when the source gives none: # a pixel set (multicolour: two make one, of colour 1 to 3)`), ...SHIP_JS, ...code(`
const ship = SHIP.map(r => Array.from({ length: W }, (_, x) => (multicolor ? (r[2 * x] === "#" ? 2 : 0) + (r[2 * x + 1] === "#" ? 1 : 0) : +(r[x] === "#"))));
// the source's sprites that have a pixel set (own), else the ship
const pictures = source.filter(b => b.some(v => v)).map(pixelsOf), own = pictures.length > 0;
if (!own) pictures.push(ship);
// a pixel of a picture (0 outside it), an empty sprite, and a sprite as its rows: . not set, # set (multicolour: . 1 2 3)
const pixel = (p, x, y) => (x >= 0 && x < W && y >= 0 && y < H ? p[y][x] : 0);
const sprite = () => Array.from({ length: H }, () => new Array(W).fill(0));
const rows = s => s.map(r => r.map(v => (multicolor ? ".123"[v] : ".#"[v])).join(""));
// a sprite drawn from a picture: sourceAt(x, y) gives the point of the picture that comes to the point x, y, in pixels
// of a hires sprite (a multicolour pixel is two wide), its middle at 12, 10.5
const draw = (p, sourceAt) => {
  const s = sprite();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [sx, sy] = sourceAt((x + 0.5) * wide, y + 0.5);
    s[y][x] = pixel(p, Math.floor(sx / wide), Math.floor(sy));
  }
  return s;
};
const whose = own ? "the source's sprite" + (pictures.length > 1 ? "s" : "") : "the ship (the source gives none)";`)],
  py: [...code(`
import math

source, multicolor = [list(b) for b in block.inputs.source], block.inputs.multicolor
W, H, wide = (12, 21, 2) if multicolor else (24, 21, 1)   # a multicolour pixel is two wide

# a sprite's 63 bytes as rows of pixels: 0 or 1 (multicolour: 0 to 3)
def pixels_of(b):
    if multicolor:
        return [[(b[3 * y + (x >> 2)] >> (6 - 2 * (x & 3))) & 3 for x in range(W)] for y in range(H)]
    return [[(b[3 * y + (x >> 3)] >> (7 - (x & 7))) & 1 for x in range(W)] for y in range(H)]

# the ship, when the source gives none: # a pixel set (multicolour: two make one, of colour 1 to 3)`), ...SHIP_PY, ...code(`
def ship_row(r):
    if multicolor:
        return [(2 if r[2 * x] == "#" else 0) + (1 if r[2 * x + 1] == "#" else 0) for x in range(W)]
    return [1 if c == "#" else 0 for c in r]

# the source's sprites that have a pixel set (own), else the ship
pictures = [pixels_of(b) for b in source if any(b)]
own = len(pictures) > 0
if not own:
    pictures.append([ship_row(r) for r in SHIP])

# a pixel of a picture (0 outside it), an empty sprite, and a sprite as its rows: . not set, # set (multicolour: . 1 2 3)
def pixel(p, x, y):
    return p[y][x] if 0 <= x < W and 0 <= y < H else 0

def sprite():
    return [[0] * W for _ in range(H)]

def rows(s):
    return ["".join(".123"[v] if multicolor else ".#"[v] for v in r) for r in s]

# a sprite drawn from a picture: source_at(x, y) gives the point of the picture that comes to the point x, y, in pixels
# of a hires sprite (a multicolour pixel is two wide), its middle at 12, 10.5
def draw(p, source_at):
    s = sprite()
    for y in range(H):
        for x in range(W):
            sx, sy = source_at((x + 0.5) * wide, y + 0.5)
            s[y][x] = pixel(p, math.floor(sx / wide), math.floor(sy))
    return s

whose = ("the source's sprite" + ("s" if len(pictures) > 1 else "")) if own else "the ship (the source gives none)"`)],
};

interface Anim {
  name: string; title: string; about: string; boxTitle: string;
  /** what it does, after MADE (and MOVED) */
  text: string[];
  /** it moves the sprites of the source */
  moves?: boolean;
  /** (one that moves) it gives a sprite for each sprite of the source, not as many as frames says */
  each?: boolean;
  /** its @about and @in lines (written with //: Python's get #) */
  decl: string[];
  /** its settings, in JavaScript and in Python */
  settings: Record<Code, string[]>;
  /** the frames made and given */
  body: Record<Code, string[]>;
}

const ANIMS: Anim[] = [
  {
    name: 'anim_star', title: 'Sprite animation: spinning star', boxTitle: 'A spinning star, a sprite animation',
    about: 'Sprites of a star of a few points turning round, filled or its edge only, for a sprite block of the Assembler (the Inspector\'s Script).',
    text: ['A star of a few points turning round, filled or its edge only. One loop', 'turns it by one point (turn: more), so that the last frame leads to the', 'first.'],
    decl: [
      '// @about A star turning round: the frames of a turn by one of its points as sprites',
      '// @in  frames:     byte = 16      // how many sprites: the frames of the animation',
      '// @in  points:     byte = 5       // how many points the star has',
      '// @in  inner:      byte = 45      // how deep it is between the points, in percent of its radius (100: a polygon)',
      '// @in  radius:     byte = 10      // how far its points reach from the middle, in pixels (10 fills a sprite\'s height)',
      '// @in  filled:     bool = true    // filled in (false: its edge only)',
    ],
    settings: {
      js: ['const turn = 1;             // how many of its points it turns by in one loop (1: the least that loops smoothly)'],
      py: ['TURN = 1                    # how many of its points it turns by in one loop (1: the least that loops smoothly)'],
    },
    body: {
      js: code(`
const { frames, points, inner, radius, filled } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (points < 2) throw new Error("points: 2 at least");
// whether a point is inside a shape of corners ([x, y] each): a line from it crosses the edges an odd number of times
const inside = (corners, x, y) => {
  let odd = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [xi, yi] = corners[i], [xj, yj] = corners[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
};
const sprites = [];
for (let f = 0; f < frames; f++) {
  // its corners, a point and a dip in turn, turned on a little each frame
  const start = -Math.PI / 2 + 2 * Math.PI / points * turn * f / frames, corners = [];
  for (let k = 0; k < 2 * points; k++) {
    const r = k % 2 ? radius * inner / 100 : radius, a = start + Math.PI * k / points;
    corners.push([12 + r * Math.cos(a), 10.5 + r * Math.sin(a)]);
  }
  const s = sprite();
  if (filled) fill(s, (x, y) => inside(corners, x, y));
  corners.forEach(([x, y], k) => {
    const [x1, y1] = corners[(k + 1) % corners.length];
    line(s, x, y, x1, y1);
  });
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of a star of " + points + " points turning" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
inputs = block.inputs
frames, points, inner, radius, filled = inputs.frames, inputs.points, inputs.inner, inputs.radius, inputs.filled
if frames < 1:
    raise ValueError("frames: 1 at least")
if points < 2:
    raise ValueError("points: 2 at least")

# whether a point is inside a shape of corners ((x, y) each): a line from it crosses the edges an odd number of times
def inside(corners, x, y):
    odd = False
    j = len(corners) - 1
    for i in range(len(corners)):
        (xi, yi), (xj, yj) = corners[i], corners[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            odd = not odd
        j = i
    return odd

sprites = []
for f in range(frames):
    # its corners, a point and a dip in turn, turned on a little each frame
    start = -math.pi / 2 + 2 * math.pi / points * TURN * f / frames
    corners = []
    for k in range(2 * points):
        r = radius * inner / 100 if k % 2 else radius
        a = start + math.pi * k / points
        corners.append((12 + r * math.cos(a), 10.5 + r * math.sin(a)))
    s = sprite()
    if filled:
        fill(s, lambda x, y: inside(corners, x, y))
    for k, (x, y) in enumerate(corners):
        x1, y1 = corners[(k + 1) % len(corners)]
        line(s, x, y, x1, y1)
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of a star of {points} points turning" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_ball', title: 'Sprite animation: bouncing ball', boxTitle: 'A bouncing ball, a sprite animation',
    about: 'Sprites of a ball bouncing, flattened where it lands, for a sprite block of the Assembler (the Inspector\'s Script).',
    text: ['A ball bouncing on the sprite\'s bottom edge, flattened where it lands:', 'one bounce, so that the last frame leads to the first.'],
    decl: [
      '// @about A ball bouncing, flattened where it lands: one bounce as sprites',
      '// @in  frames:     byte = 16      // how many sprites: the frames of one bounce',
      '// @in  radius:     byte = 5       // how big the ball is, in pixels from its middle',
      '// @in  height:     byte = 10      // how high it bounces, in pixels (with the ball, 21 fills a sprite)',
      '// @in  squash:     byte = 40      // how flat it is where it lands, in percent',
    ],
    settings: {
      js: ['const shine = true;         // a spot of light on the ball: its pixels left out'],
      py: ['SHINE = True                # a spot of light on the ball: its pixels left out'],
    },
    body: {
      js: code(`
const { frames, radius, height, squash } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (radius < 1) throw new Error("radius: 1 at least");
const sprites = [];
for (let f = 0; f < frames; f++) {
  const t = f / frames;                     // 0 where it lands, then up and down again
  const up = height * 4 * t * (1 - t);      // how far above the ground it is
  // flat where it lands, a little just above the ground, round in the air
  const flat = Math.min(0.9, squash / 100 * (f === 0 ? 1 : 0.4 * Math.max(0, 1 - up / radius)));
  const ry = radius * (1 - flat), rx = radius * (1 + 0.8 * flat), x0 = 12, y0 = 21 - up - ry;
  const s = sprite();
  fill(s, (x, y) => ((x - x0) / rx) ** 2 + ((y - y0) / ry) ** 2 <= 1);
  if (shine) fill(s, (x, y) => ((x - x0 + 0.4 * rx) / (0.28 * rx)) ** 2 + ((y - y0 + 0.4 * ry) / (0.28 * ry)) ** 2 <= 1, 0);
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of a ball bouncing " + height + " pixels high" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
inputs = block.inputs
frames, radius, height, squash = inputs.frames, inputs.radius, inputs.height, inputs.squash
if frames < 1:
    raise ValueError("frames: 1 at least")
if radius < 1:
    raise ValueError("radius: 1 at least")
sprites = []
for f in range(frames):
    t = f / frames                      # 0 where it lands, then up and down again
    up = height * 4 * t * (1 - t)       # how far above the ground it is
    # flat where it lands, a little just above the ground, round in the air
    flat = min(0.9, squash / 100 * (1 if f == 0 else 0.4 * max(0, 1 - up / radius)))
    ry, rx = radius * (1 - flat), radius * (1 + 0.8 * flat)
    x0, y0 = 12, 21 - up - ry
    s = sprite()
    fill(s, lambda x, y: ((x - x0) / rx) ** 2 + ((y - y0) / ry) ** 2 <= 1)
    if SHINE:
        fill(s, lambda x, y: ((x - x0 + 0.4 * rx) / (0.28 * rx)) ** 2 + ((y - y0 + 0.4 * ry) / (0.28 * ry)) ** 2 <= 1, 0)
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of a ball bouncing {height} pixels high" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_explosion', title: 'Sprite animation: explosion', boxTitle: 'An explosion, a sprite animation',
    about: 'Sprites of an explosion: a ball of fire that becomes a ring, and sparks flying out and dying away, for a sprite block of the Assembler (the Inspector\'s Script).',
    text: ['An explosion: a ball of fire in the middle that grows into a ring, and', 'sparks flying out, fast at first, each dying away at its own time. The', 'seed picks the sparks: the same seed, the same explosion.'],
    decl: [
      '// @about An explosion: a ball of fire that becomes a ring, sparks flying out and dying away',
      '// @in  frames:     byte = 12      // how many sprites: the frames of the explosion',
      '// @in  sparks:     byte = 40      // how many sparks fly out',
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same sparks',
    ],
    settings: {
      js: ['const fire = true;          // a ball of fire in the middle at the start, which becomes a ring'],
      py: ['FIRE = True                 # a ball of fire in the middle at the start, which becomes a ring'],
    },
    body: {
      js: [...code(`
const { frames, sparks, seed } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");`), '', ...CHANCE.js, ...code(`
// each spark: which way it flies, how fast, and when it dies (0 to 1: the explosion's start to its end)
const flying = [];
for (let k = 0; k < sparks; k++) flying.push({ a: 2 * Math.PI * random(), speed: 0.4 + 0.6 * random(), life: 0.45 + 0.55 * random() });
const sprites = [];
for (let f = 0; f < frames; f++) {
  const t = frames > 1 ? f / (frames - 1) : 0;    // 0 at the start, 1 at the end
  const s = sprite();
  if (fire && t < 0.45) {
    // a ball that grows, hollow once it is big: a ring
    const out = 2 + 16 * t, hole = Math.max(0, 24 * t - 3);
    fill(s, (x, y) => {
      const d = Math.hypot(x - 12, y - 10.5);
      return d <= out && d >= hole;
    });
  }
  for (const p of flying) if (t <= p.life) {
    const d = 11 * p.speed * (1 - (1 - t) ** 2);  // fast at first, slower as it goes
    plot(s, 12 + d * Math.cos(p.a), 10.5 + d * Math.sin(p.a));
    // a tail while it is fast
    if (t > 0.1 && t < 0.6) plot(s, 12 + 0.8 * d * Math.cos(p.a), 10.5 + 0.8 * d * Math.sin(p.a));
  }
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of an explosion of " + sparks + " sparks" + (block.run ? "" : "${NOTE}"));`)],
      py: [...code(`
inputs = block.inputs
frames, sparks, seed = inputs.frames, inputs.sparks, inputs.seed
if frames < 1:
    raise ValueError("frames: 1 at least")`), '', ...CHANCE.py, ...code(`

# each spark: which way it flies, how fast, and when it dies (0 to 1: the explosion's start to its end)
flying = []
for k in range(sparks):
    a = 2 * math.pi * random()
    speed = 0.4 + 0.6 * random()
    flying.append((a, speed, 0.45 + 0.55 * random()))
sprites = []
for f in range(frames):
    t = f / (frames - 1) if frames > 1 else 0     # 0 at the start, 1 at the end
    s = sprite()
    if FIRE and t < 0.45:
        # a ball that grows, hollow once it is big: a ring
        out, hole = 2 + 16 * t, max(0, 24 * t - 3)
        fill(s, lambda x, y: hole <= math.hypot(x - 12, y - 10.5) <= out)
    for a, speed, life in flying:
        if t <= life:
            d = 11 * speed * (1 - (1 - t) ** 2)   # fast at first, slower as it goes
            plot(s, 12 + d * math.cos(a), 10.5 + d * math.sin(a))
            # a tail while it is fast
            if 0.1 < t < 0.6:
                plot(s, 12 + 0.8 * d * math.cos(a), 10.5 + 0.8 * d * math.sin(a))
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of an explosion of {sparks} sparks" + ("" if block.run else "${NOTE}"))`)],
    },
  },
  {
    name: 'anim_cube', title: 'Sprite animation: turning cube', boxTitle: 'A turning cube, a sprite animation',
    about: 'Sprites of a wire cube turning round, leaned towards you, for a sprite block of the Assembler (the Inspector\'s Script).',
    text: ['A wire cube turning round its upright axis, leaned towards you. A cube', 'looks as it did after a quarter turn, so one loop is a quarter turn.'],
    decl: [
      '// @about A wire cube turning round, leaned towards you: a quarter turn as sprites (it then looks as it did)',
      '// @in  frames:     byte = 16      // how many sprites: the frames of a quarter turn',
      '// @in  size:       byte = 6       // half of an edge, in pixels',
      '// @in  tilt:       byte = 25      // how far it leans towards you, in degrees',
    ],
    settings: {
      js: ['const distance = 60;        // how far away the eye is, in pixels: nearer is more perspective (0: none)'],
      py: ['DISTANCE = 60               # how far away the eye is, in pixels: nearer is more perspective (0: none)'],
    },
    body: {
      js: code(`
const { frames, size, tilt } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
// its 8 corners, and its 12 edges: two corners that differ in one of x, y and z
const corners = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push([x, y, z]);
const edges = [];
for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (corners[i].filter((v, k) => v !== corners[j][k]).length === 1) edges.push([i, j]);
const lean = tilt * Math.PI / 180;
const sprites = [];
for (let f = 0; f < frames; f++) {
  const a = Math.PI / 2 * f / frames;       // a quarter turn in all: then it looks as it did
  const at = corners.map(([x, y, z]) => {
    // round its upright axis, then leaned towards you
    const x1 = x * Math.cos(a) + z * Math.sin(a), z1 = z * Math.cos(a) - x * Math.sin(a);
    const y2 = y * Math.cos(lean) - z1 * Math.sin(lean), z2 = y * Math.sin(lean) + z1 * Math.cos(lean);
    const k = distance > 0 ? distance / (distance + z2 * size) : 1;   // nearer is bigger
    return [12 + x1 * size * k, 10.5 + y2 * size * k];
  });
  const s = sprite();
  for (const [i, j] of edges) line(s, at[i][0], at[i][1], at[j][0], at[j][1]);
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of a cube turning" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
inputs = block.inputs
frames, size, tilt = inputs.frames, inputs.size, inputs.tilt
if frames < 1:
    raise ValueError("frames: 1 at least")
# its 8 corners, and its 12 edges: two corners that differ in one of x, y and z
corners = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
edges = [(i, j) for i in range(8) for j in range(i + 1, 8) if sum(a != b for a, b in zip(corners[i], corners[j])) == 1]
lean = tilt * math.pi / 180
sprites = []
for f in range(frames):
    a = math.pi / 2 * f / frames      # a quarter turn in all: then it looks as it did
    at = []
    for x, y, z in corners:
        # round its upright axis, then leaned towards you
        x1, z1 = x * math.cos(a) + z * math.sin(a), z * math.cos(a) - x * math.sin(a)
        y2, z2 = y * math.cos(lean) - z1 * math.sin(lean), y * math.sin(lean) + z1 * math.cos(lean)
        k = DISTANCE / (DISTANCE + z2 * size) if DISTANCE > 0 else 1    # nearer is bigger
        at.append((12 + x1 * size * k, 10.5 + y2 * size * k))
    s = sprite()
    for i, j in edges:
        line(s, at[i][0], at[i][1], at[j][0], at[j][1])
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of a cube turning" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_walk', title: 'Sprite animation: walking figure', boxTitle: 'A walking figure, a sprite animation',
    about: 'Sprites of a stick figure walking, a step of each leg, for a sprite block of the Assembler (the Inspector\'s Script).',
    text: ['A stick figure walking on the spot, facing right: a step of each leg,', 'the knee of the leg going forward bent, the arms swinging against the', 'legs and the body lowest with the legs apart. Move the sprite as it', 'walks for it to go somewhere.'],
    decl: [
      '// @about A stick figure walking: a step of each leg as sprites',
      '// @in  frames:     byte = 8       // how many sprites: the frames of a step of each leg',
      '// @in  stride:     byte = 30      // how far the legs swing, in degrees',
    ],
    settings: {
      js: ['const arms = true;          // the arms swing too, against the legs'],
      py: ['ARMS = True                 # the arms swing too, against the legs'],
    },
    body: {
      js: code(`
const { frames, stride } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const rad = degrees => degrees * Math.PI / 180;
// a limb from a point: so long, at an angle from straight down (more is forward, to the right); gives where it ends
const limb = (s, x, y, length, angle) => {
  const x1 = x + length * Math.sin(angle), y1 = y + length * Math.cos(angle);
  line(s, x, y, x1, y1);
  return [x1, y1];
};
const sprites = [];
for (let f = 0; f < frames; f++) {
  const phase = 2 * Math.PI * f / frames;
  const swing = rad(stride) * Math.sin(phase);  // one leg's angle (the other's is the opposite)
  const down = Math.abs(Math.sin(phase));       // lowest with the legs apart
  const s = sprite();
  // the head and the body
  fill(s, (x, y) => Math.hypot(x - 12, y - 2.6 - down) <= 2.3);
  line(s, 12, 5 + down, 12, 11.5 + down);
  // the legs: the one going forward has its knee bent
  for (const side of [1, -1]) {
    const angle = side * swing, forward = Math.max(0, side * Math.cos(phase));
    const [kx, ky] = limb(s, 12, 11.5 + down, 4.3, angle);
    limb(s, kx, ky, 4.3, angle - rad(45) * forward);
  }
  // the arms: against the legs, the elbows a little bent
  if (arms) for (const side of [1, -1]) {
    const angle = -0.8 * side * swing;
    const [ex, ey] = limb(s, 12, 6.5 + down, 3.3, angle);
    limb(s, ex, ey, 3.3, angle + rad(20));
  }
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of a figure walking" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
inputs = block.inputs
frames, stride = inputs.frames, inputs.stride
if frames < 1:
    raise ValueError("frames: 1 at least")

# a limb from a point: so long, at an angle from straight down (more is forward, to the right); gives where it ends
def limb(s, x, y, length, angle):
    x1, y1 = x + length * math.sin(angle), y + length * math.cos(angle)
    line(s, x, y, x1, y1)
    return x1, y1

sprites = []
for f in range(frames):
    phase = 2 * math.pi * f / frames
    swing = math.radians(stride) * math.sin(phase)   # one leg's angle (the other's is the opposite)
    down = abs(math.sin(phase))                      # lowest with the legs apart
    s = sprite()
    # the head and the body
    fill(s, lambda x, y: math.hypot(x - 12, y - 2.6 - down) <= 2.3)
    line(s, 12, 5 + down, 12, 11.5 + down)
    # the legs: the one going forward has its knee bent
    for side in (1, -1):
        angle, forward = side * swing, max(0, side * math.cos(phase))
        kx, ky = limb(s, 12, 11.5 + down, 4.3, angle)
        limb(s, kx, ky, 4.3, angle - math.radians(45) * forward)
    # the arms: against the legs, the elbows a little bent
    if ARMS:
        for side in (1, -1):
            angle = -0.8 * side * swing
            ex, ey = limb(s, 12, 6.5 + down, 3.3, angle)
            limb(s, ex, ey, 3.3, angle + math.radians(20))
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of a figure walking" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_rotate', title: 'Sprite animation: sprite turned round', boxTitle: 'A sprite turned round, a sprite animation', moves: true,
    about: 'Sprites of a sprite of the source turned round, a little more each frame, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source).',
    text: ['A sprite of the source turned round its middle, a little more each frame:', 'once round in all the frames (turn: more, less, or the other way).'],
    decl: [
      '// @about A sprite of the source turned round: a little more each frame',
      ...SOURCE_INS,
      '// @in  frames:     byte = 16      // how many sprites: the frames of the turn',
      '// @in  turn:       sword = 360    // how far it turns in all the frames, in degrees: 360 once round clockwise, -360 the other way',
    ],
    settings: {
      js: ['const centreX = 12;          // the point it turns round, from the left edge in pixels (12: the middle)', 'const centreY = 10.5;        // the point it turns round, from the top in pixels (10.5: the middle)'],
      py: ['CENTRE_X = 12                # the point it turns round, from the left edge in pixels (12: the middle)', 'CENTRE_Y = 10.5              # the point it turns round, from the top in pixels (10.5: the middle)'],
    },
    body: {
      js: code(`
const { frames, turn } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const sprites = [];
for (let f = 0; f < frames; f++) {
  const a = turn * Math.PI / 180 * f / frames, c = Math.cos(a), s = Math.sin(a);
  // each point gets the picture's point turned back by the angle
  sprites.push(rows(draw(pictures[f % pictures.length], (x, y) => [centreX + c * (x - centreX) + s * (y - centreY), centreY - s * (x - centreX) + c * (y - centreY)])));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of " + whose + " turned round" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
frames, turn = block.inputs.frames, block.inputs.turn
if frames < 1:
    raise ValueError("frames: 1 at least")
sprites = []
for f in range(frames):
    a = turn * math.pi / 180 * f / frames
    c, s = math.cos(a), math.sin(a)
    # each point gets the picture's point turned back by the angle
    sprites.append(rows(draw(pictures[f % len(pictures)], lambda x, y: (CENTRE_X + c * (x - CENTRE_X) + s * (y - CENTRE_Y), CENTRE_Y - s * (x - CENTRE_X) + c * (y - CENTRE_Y)))))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of {whose} turned round" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_zoom', title: 'Sprite animation: sprite zoomed', boxTitle: 'A sprite zoomed in and out, a sprite animation', moves: true,
    about: 'Sprites of a sprite of the source growing and shrinking round its middle, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source).',
    text: ['A sprite of the source growing and shrinking round its middle, from its', 'smallest to its largest and back, smoothly, in one loop.'],
    decl: [
      '// @about A sprite of the source growing and shrinking round its middle',
      ...SOURCE_INS,
      '// @in  frames:     byte = 16      // how many sprites: the frames of the animation',
      '// @in  smallest:   byte = 40      // how big it is at its smallest, in percent',
      '// @in  largest:    byte = 100     // how big it is at its largest, in percent (more than 100: bigger than the sprite, cut off)',
    ],
    settings: {
      js: ['const back = true;          // it grows and shrinks again in the loop (false: it grows, then starts small again)'],
      py: ['BACK = True                 # it grows and shrinks again in the loop (false: it grows, then starts small again)'],
    },
    body: {
      js: code(`
const { frames, smallest, largest } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
if (smallest < 1 || largest < 1) throw new Error("smallest and largest: 1 percent at least");
const sprites = [];
for (let f = 0; f < frames; f++) {
  // how far from its smallest to its largest: smoothly there and back, or straight up
  const t = back ? (1 - Math.cos(2 * Math.PI * f / frames)) / 2 : frames > 1 ? f / (frames - 1) : 0;
  const k = (smallest + (largest - smallest) * t) / 100;
  sprites.push(rows(draw(pictures[f % pictures.length], (x, y) => [12 + (x - 12) / k, 10.5 + (y - 10.5) / k])));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of " + whose + " from " + smallest + "% to " + largest + "%" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
frames, smallest, largest = block.inputs.frames, block.inputs.smallest, block.inputs.largest
if frames < 1:
    raise ValueError("frames: 1 at least")
if smallest < 1 or largest < 1:
    raise ValueError("smallest and largest: 1 percent at least")
sprites = []
for f in range(frames):
    # how far from its smallest to its largest: smoothly there and back, or straight up
    t = (1 - math.cos(2 * math.pi * f / frames)) / 2 if BACK else (f / (frames - 1) if frames > 1 else 0)
    k = (smallest + (largest - smallest) * t) / 100
    sprites.append(rows(draw(pictures[f % len(pictures)], lambda x, y: (12 + (x - 12) / k, 10.5 + (y - 10.5) / k))))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of {whose} from {smallest}% to {largest}%" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_flip', title: 'Sprite animation: sprite flipped over', boxTitle: 'A sprite flipped over, a sprite animation', moves: true,
    about: 'Sprites of a sprite of the source turning over like a coin, or like a sign round its level axis, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source).',
    text: ['A sprite of the source turning over once, like a coin round its upright', 'axis, or like a sign round its level axis: thinner and thinner, its edge,', 'then its back, which is its front the wrong way round.'],
    decl: [
      '// @about A sprite of the source turning over like a coin, or like a sign round its level axis',
      ...SOURCE_INS,
      '// @in  frames:     byte = 16      // how many sprites: the frames of a turn',
      '// @in  upright:    bool = true    // round its upright axis, as a coin turns (false: round its level axis, as a sign flips over)',
    ],
    settings: {
      js: ['const mirror = true;        // its back is its front the wrong way round, as a card\'s would be (false: the front again)'],
      py: ['MIRROR = True               # its back is its front the wrong way round, as a card\'s would be (false: the front again)'],
    },
    body: {
      js: code(`
const { frames, upright } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");
const sprites = [];
for (let f = 0; f < frames; f++) {
  // how wide it is now: never quite nothing, so that its edge shows; below 0 its back shows
  const c = Math.cos(2 * Math.PI * f / frames);
  let k = Math.max(Math.abs(c), 0.08);
  if (c < 0 && mirror) k = -k;
  sprites.push(rows(draw(pictures[f % pictures.length], (x, y) => (upright ? [12 + (x - 12) / k, y] : [x, 10.5 + (y - 10.5) / k]))));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of " + whose + " flipped over" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
frames, upright = block.inputs.frames, block.inputs.upright
if frames < 1:
    raise ValueError("frames: 1 at least")
sprites = []
for f in range(frames):
    # how wide it is now: never quite nothing, so that its edge shows; below 0 its back shows
    c = math.cos(2 * math.pi * f / frames)
    k = max(abs(c), 0.08)
    if c < 0 and MIRROR:
        k = -k
    sprites.append(rows(draw(pictures[f % len(pictures)], lambda x, y: (12 + (x - 12) / k, y) if upright else (x, 10.5 + (y - 10.5) / k))))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of {whose} flipped over" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_dissolve', title: 'Sprite animation: sprite dissolving', boxTitle: 'A sprite dissolving, a sprite animation', moves: true,
    about: 'Sprites of a sprite of the source going pixel by pixel in an order of chance, or coming, for a sprite block of the Assembler (the Inspector keeps the sprite drawn in the block as its source).',
    text: ['A sprite of the source going pixel by pixel, in an order of chance, from', 'the whole sprite to nothing (appear: the other way). The seed picks the', 'order: the same seed, the same order.'],
    decl: [
      '// @about A sprite of the source going pixel by pixel, in an order of chance (or coming)',
      ...SOURCE_INS,
      '// @in  frames:     byte = 16      // how many sprites: from the whole sprite to nothing',
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same order',
      '// @in  appear:     bool = false   // the other way round: from nothing to the whole sprite',
    ],
    settings: {
      js: ['const pingpong = false;     // it goes and comes back in the frames (false: one way only)'],
      py: ['PINGPONG = False            # it goes and comes back in the frames (false: one way only)'],
    },
    body: {
      js: [...code(`
const { frames, seed, appear } = block.inputs;
if (frames < 1) throw new Error("frames: 1 at least");`), '', ...CHANCE.js, ...code(`
// the order the pixels go in: every place of the sprite, shuffled, and each place's turn
const order = [];
for (let i = 0; i < W * H; i++) order.push(i);
for (let i = order.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [order[i], order[j]] = [order[j], order[i]];
}
const turn = new Array(W * H);
order.forEach((place, k) => { turn[place] = k; });
const sprites = [];
for (let f = 0; f < frames; f++) {
  // how much of it is gone: 0 the whole sprite, 1 nothing
  let gone = pingpong ? 1 - Math.abs(1 - 2 * f / frames) : frames > 1 ? f / (frames - 1) : 0;
  if (appear) gone = 1 - gone;
  const p = pictures[f % pictures.length], s = sprite();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (turn[y * W + x] >= gone * W * H) s[y][x] = p[y][x];
  sprites.push(rows(s));
}
block.output("sprites", sprites);
block.output("count", frames);
print(frames + " sprites of " + whose + (appear ? " coming" : " going") + " pixel by pixel" + (block.run ? "" : "${NOTE}"));`)],
      py: [...code(`
frames, seed, appear = block.inputs.frames, block.inputs.seed, block.inputs.appear
if frames < 1:
    raise ValueError("frames: 1 at least")`), '', ...CHANCE.py, ...code(`

# the order the pixels go in: every place of the sprite, shuffled, and each place's turn
order = list(range(W * H))
for i in range(len(order) - 1, 0, -1):
    j = math.floor(random() * (i + 1))
    order[i], order[j] = order[j], order[i]
turn = [0] * (W * H)
for k, place in enumerate(order):
    turn[place] = k
sprites = []
for f in range(frames):
    # how much of it is gone: 0 the whole sprite, 1 nothing
    gone = 1 - abs(1 - 2 * f / frames) if PINGPONG else (f / (frames - 1) if frames > 1 else 0)
    if appear:
        gone = 1 - gone
    p, s = pictures[f % len(pictures)], sprite()
    for y in range(H):
        for x in range(W):
            if turn[y * W + x] >= gone * W * H:
                s[y][x] = p[y][x]
    sprites.append(rows(s))
block.output("sprites", sprites)
block.output("count", frames)
print(f"{frames} sprites of {whose}" + (" coming" if appear else " going") + " pixel by pixel" + ("" if block.run else "${NOTE}"))`)],
    },
  },
  {
    name: 'anim_invert', title: 'Sprite animation: sprite inverted', boxTitle: 'A sprite inverted (EOR), for a sprite block', moves: true, each: true,
    about: 'The sprites of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a sprite block of the Assembler. After another script in a series it inverts what that one made.',
    text: ['Every sprite of the source inverted: each of its bytes EORed (xor) with', 'a byte of mask, which is a word: its first byte (the high one) for the', 'rows 0, 2, 4 …, its second (the low one) for the rows 1, 3, 5 …. With', '$ffff every pixel is the other way round: set where it was not, not set', 'where it was (multicolour: colour 3 for 0, 2 for 1). Another mask turns', 'only the bits it has: $aa55 a checkerboard, $ff00 every other row, $f0f0', 'the left half of each byte, $aaaa every other column. Done twice with the', 'same mask, the sprites are as they were.'],
    decl: [
      '// @about The sprites of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff: every pixel the other way round, $aa55: a checkerboard)',
      ...SOURCE_INS,
      '// @in  mask:       word = $ffff   // what the bytes are EORed with, a byte for every other row: $ffff turns every pixel round, $aa55 gives a checkerboard, $ff00 turns every other row',
    ],
    settings: {
      js: ['const emptyToo = true;      // a sprite of the source with no pixel set is inverted too: all of it set (false: it stays empty)'],
      py: ['EMPTY_TOO = True            # a sprite of the source with no pixel set is inverted too: all of it set (false: it stays empty)'],
    },
    body: {
      js: code(`
const { mask } = block.inputs;
// the mask's two bytes: the first (the high one) for a sprite's rows 0, 2, 4 …, the second for its rows 1, 3, 5 …
const rowMask = row => (row & 1 ? mask & 255 : mask >> 8);
// a picture's rows of pixels as a sprite's 63 bytes
const bytesOf = p => {
  const b = new Array(63).fill(0);
  p.forEach((r, y) => r.forEach((v, x) => { b[3 * y + ((x * wide) >> 3)] |= v << (multicolor ? 6 - 2 * (x & 3) : 7 - (x & 7)); }));
  return b;
};
// the sprites to invert: the source's as they are, every one of them (the ship when it gives none)
const from = own ? source.map(b => Array.from(b).slice(0, 63)) : [bytesOf(pictures[0])];
// three bytes a row
const sprites = from.map(b => (emptyToo || b.some(v => v) ? b.map((v, i) => v ^ rowMask((i / 3) | 0)) : b));
block.output("sprites", sprites);
block.output("count", sprites.length);
print(sprites.length + " sprite" + (sprites.length === 1 ? "" : "s") + " of " + whose + " inverted (EOR $" + mask.toString(16).padStart(4, "0") + ")" + (block.run ? "" : "${NOTE}"));`),
      py: code(`
mask = block.inputs.mask

# the mask's two bytes: the first (the high one) for a sprite's rows 0, 2, 4 …, the second for its rows 1, 3, 5 …
def row_mask(row):
    return mask & 255 if row & 1 else mask >> 8

# a picture's rows of pixels as a sprite's 63 bytes
def bytes_of(p):
    b = [0] * 63
    for y in range(H):
        for x in range(W):
            b[3 * y + ((x * wide) >> 3)] |= p[y][x] << ((6 - 2 * (x & 3)) if multicolor else (7 - (x & 7)))
    return b

# the sprites to invert: the source's as they are, every one of them (the ship when it gives none)
start = [b[:63] for b in source] if own else [bytes_of(pictures[0])]
# three bytes a row
sprites = [[v ^ row_mask(i // 3) for i, v in enumerate(b)] if EMPTY_TOO or any(b) else b for b in start]
block.output("sprites", sprites)
block.output("count", len(sprites))
print(str(len(sprites)) + " sprite" + ("" if len(sprites) == 1 else "s") + " of " + whose + " inverted (EOR $" + format(mask, "04x") + ")" + ("" if block.run else "${NOTE}"))`),
    },
  },
  {
    name: 'anim_mask', title: 'Sprite animation: sprite masked', boxTitle: 'A sprite masked by a sprite (AND, OR, XOR)', moves: true, each: true,
    about: 'The sprites of the source with another sprite as a mask over them, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a sprite block of the Assembler. After another script in a series it masks what that one made.',
    text: ['Every sprite of the source put together with a sprite of mask, a byte', 'with the byte at the same place. op says how:', '  and  a pixel stays only where the mask has one too: the sprite is seen', '       through the mask', '  or   a pixel is set where either has one: the mask is drawn on it', '  xor  a pixel is turned the other way round where the mask has one', '       (EOR): done twice with the same mask, the sprite is as it was', 'mask is a label of a sprite block of the source. When source and mask', 'have not the same number of sprites the fewer take turns, so one sprite', 'under a mask of 8 frames gives 8 sprites. With no mask it is the disc', 'drawn below. Multicolour sprites are masked bit by bit: draw the mask in', 'colour 3 for whole pixels.'],
    decl: [
      '// @about The sprites of the source with another sprite as a mask over them: and (only what the mask covers stays), or (the mask is added) or xor (what the mask covers is turned the other way round)',
      ...SOURCE_INS,
      '// @in  mask:       sprite[] = []  // the sprites that are the mask: a label of a sprite block; fewer than the source\'s take turns; none: a disc',
      '// @in  op:         text of and|or|xor = "and"  // how the mask is used: and (only what it covers stays), or (it is added) or xor (what it covers is turned the other way round)',
    ],
    settings: {
      js: ['const radius = 8;           // the disc that is the mask when none is given: its radius in pixels'],
      py: ['RADIUS = 8                  # the disc that is the mask when none is given: its radius in pixels'],
    },
    body: {
      js: code(`
const { mask, op } = block.inputs;
const how = { and: (a, b) => a & b, or: (a, b) => a | b, xor: (a, b) => a ^ b }[op];
if (!how) throw new Error('op: "and", "or" or "xor", not "' + op + '"');
// a picture's rows of pixels as a sprite's 63 bytes
const bytesOf = p => {
  const b = new Array(63).fill(0);
  p.forEach((r, y) => r.forEach((v, x) => { b[3 * y + ((x * wide) >> 3)] |= v << (multicolor ? 6 - 2 * (x & 3) : 7 - (x & 7)); }));
  return b;
};
// the disc, every bit of its pixels set, its middle at 12, 10.5
const disc = () => sprite().map((r, y) => r.map((_, x) => (((x + 0.5) * wide - 12) ** 2 + (y - 10) ** 2 <= radius * radius ? (multicolor ? 3 : 1) : 0)));
// the sprites and their masks, every one as it is (the ship and the disc when none are given)
const from = own ? source.map(b => Array.from(b).slice(0, 63)) : [bytesOf(pictures[0])];
const masks = mask.length ? mask.map(b => Array.from(b).slice(0, 63)) : [bytesOf(disc())];
// as many as there are of the more, the others in turn
const sprites = Array.from({ length: Math.max(from.length, masks.length) }, (_, n) => {
  const m = masks[n % masks.length];
  return from[n % from.length].map((v, i) => how(v, m[i]));
});
block.output("sprites", sprites);
block.output("count", sprites.length);
print(sprites.length + " sprite" + (sprites.length === 1 ? "" : "s") + " of " + whose + " " + op.toUpperCase() + " " + (mask.length ? "the mask's " + mask.length : "a disc (no mask is given)") + (block.run ? "" : "${NOTE}"));`),
      py: code(`
mask, op = [list(b) for b in block.inputs.mask], block.inputs.op
if op not in ("and", "or", "xor"):
    raise ValueError(f'op: "and", "or" or "xor", not "{op}"')

def how(a, b):
    return a & b if op == "and" else a | b if op == "or" else a ^ b

# a picture's rows of pixels as a sprite's 63 bytes
def bytes_of(p):
    b = [0] * 63
    for y in range(H):
        for x in range(W):
            b[3 * y + ((x * wide) >> 3)] |= p[y][x] << ((6 - 2 * (x & 3)) if multicolor else (7 - (x & 7)))
    return b

# the disc, every bit of its pixels set, its middle at 12, 10.5
def disc():
    return [[(3 if multicolor else 1) if ((x + 0.5) * wide - 12) ** 2 + (y - 10) ** 2 <= RADIUS * RADIUS else 0 for x in range(W)] for y in range(H)]

# the sprites and their masks, every one as it is (the ship and the disc when none are given)
start = [b[:63] for b in source] if own else [bytes_of(pictures[0])]
masks = [b[:63] for b in mask] if mask else [bytes_of(disc())]
# as many as there are of the more, the others in turn
sprites = [[how(v, m) for v, m in zip(start[n % len(start)], masks[n % len(masks)])] for n in range(max(len(start), len(masks)))]
block.output("sprites", sprites)
block.output("count", len(sprites))
print(str(len(sprites)) + " sprite" + ("" if len(sprites) == 1 else "s") + " of " + whose + " " + op.upper() + " " + ("the mask's " + str(len(mask)) if mask else "a disc (no mask is given)") + ("" if block.run else "${NOTE}"))`),
    },
  },
];

/** the end of one that draws its own pictures: its sprites joined with those of a script before it (the kit's
 *  joined), and how many there are then */
const GIVEN: Record<Code, [string[], string[]]> = {
  js: [['block.output("sprites", sprites);', 'block.output("count", frames);'], ['const all = joined(sprites);', 'block.output("sprites", all);', 'block.output("count", all.length);']],
  py: [['block.output("sprites", sprites)', 'block.output("count", frames)'], ['made = joined(sprites)', 'block.output("sprites", made)', 'block.output("count", len(made))']],
};
function drawnBody(a: Anim, lang: Code): string[] {
  const [was, now] = GIVEN[lang], body = a.body[lang], at = body.indexOf(was[0]);
  if (at < 0 || body[at + 1] !== was[1]) throw new Error(`${a.name} (${lang}): the lines that give its sprites are not found`);
  return [...body.slice(0, at), ...now, ...body.slice(at + 2)];
}

function template(a: Anim, lang: Code): ScriptTemplate {
  return animTemplate({
    ...a,
    text: [...(a.each ? MADE_EACH : MADE), '', ...a.text, '', ...(a.each ? MOVED_EACH : a.moves ? MOVED : JOINED)],
    decl: a.each ? [...a.decl, ...DRAWN_OUTS] : a.moves ? [...a.decl, ...OUTS] : [...a.decl, ...JOIN_INS, ...DRAWN_OUTS],
    body: a.moves ? a.body : { ...a.body, [lang]: drawnBody(a, lang) },
    kitTitle: a.moves ? 'the sprites to start from: the source\'s, or the ship drawn here' : 'drawing: a sprite is 21 rows of 24 pixels, 1 where one is set',
    kit: a.moves ? MOVE : DRAW,
  }, lang);
}

/** the sprite animations in JavaScript, in the order the lists show them */
export const ANIM_JS: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'js'));
/** the same in Python, one for one */
export const ANIM_PY: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'py'));
/** the ship the ones that move a sprite of the source draw when it gives none (24 pixels a row, # set) */
export const ANIM_SHIP: readonly string[] = SHIP;
