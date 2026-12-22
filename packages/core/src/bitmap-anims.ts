/* =====================================================================
 * Bitmap animations (spec 10.7, Tecken- och bitmapanimationer): templates in JavaScript and Python that make an
 * animation for a bitmap block of an Assembler project by colour cycling. A bitmap is 8000 bytes, too many for a frame
 * each, so the animation is one multicolour bitmap in bands of its four pixel values (0 to 3), and a table of the four
 * steps of its colours: a program that gives the four the next step's colours every few frames moves the bands a band
 * on. The Inspector's Script gives a bitmap block one of them, and the block's lines are the picture and the table. Five
 * pictures: a tunnel, a spiral, ripples, a plasma and waves. One more takes a bitmap in and gives it inverted (EOR):
 * the one drawn in the block, or what a script before it in a series made, with its colour cycle; and one puts such a
 * bitmap together with another, the mask (and, or, xor). The Python ones are the JavaScript ones written in Python,
 * one for one, the same picture from the same inputs.
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';
import { animTemplate, CHANCE, code, MASK_OP, MASK_OP_IN, type Code } from './anim-kit';

/** what every bitmap animation's comment says first */
const MADE = [
  'A bitmap animation for a bitmap block of an Assembler project, by colour',
  'cycling: a bitmap is 8000 bytes, too many for a frame each, so this is one',
  'multicolour bitmap in bands of its four pixel values, 0 to 3, and the',
  'program moves the bands by giving the four values the next colours in',
  'turn. The Inspector\'s Script (under the block\'s Type) gives the block this',
  'script, and its lines are then the picture, under the block\'s label (pic),',
  'and pic_cycle, its four steps of 3 bytes: the background ($d021), the',
  'screen\'s byte (pixel 1\'s colour high, 2\'s low) and colour RAM\'s (pixel',
  '3\'s). Multicolour bitmap mode on ($d011 bit 5, $d016 bit 4), each step,',
  'with x 0, 3, 6 or 9 (counted down, it goes back):',
  '',
  '    lda pic_cycle,x      sta $d021',
  '    lda pic_cycle+1,x    into the screen\'s 1000 bytes (where $d018 says)',
  '    lda pic_cycle+2,x    into colour RAM\'s 1000 bytes, from $d800',
  '',
  'An input changed in the Inspector makes the block again.',
];
/** what the one that takes a bitmap in says first, and of its source */
const MADE_MOVED = [
  'A script for a bitmap block of an Assembler project: the Inspector\'s',
  'Script (under the block\'s Type) gives the block this script, and the',
  'block\'s lines are then the bitmap it makes, under the block\'s label. An',
  'input changed in the Inspector makes the block again.',
];
const MOVED = [
  'source is the bitmap it starts from: the one a script before this one',
  'made, when the block runs its scripts in series (Then, under the script\'s',
  'inputs), or a label of a bitmap block of the source. Given a block with a',
  'bitmap drawn in it, the Inspector keeps that bitmap as the block\'s label',
  'with _base after it (pic_base) and gives it here: draw in it and Run.',
  'With none it starts from rings round the middle. multicolor: it is a',
  'multicolour bitmap, 160 pixels a row, two bits each; the block is then',
  'marked multicolor, so that it is drawn so.',
  '',
  'cycle is the colour cycle of the source, when a script before this one',
  'gives one (the bitmap animations do): it goes on as it is, under the',
  'block\'s label with _cycle after it. With none there is none.',
];
/** the end of what a run prints when no block ran it */
const NOTE = ': a bitmap block given this script in the Inspector writes them into the source';

/** the declarations of the outputs every bitmap animation has */
const OUTS = [
  '// @out picture:    bitmap multicolor // the picture, under the block\'s label: its pixels 0 to 3 in bands',
  '// @out cycle:      byte[]         // the colour cycle: 4 steps of 3 bytes ($d021, the screen\'s byte, colour RAM\'s)',
];
/** the inputs and the outputs of the one that takes a bitmap in */
const SOURCE_INS = [
  '// @in  source:     bitmap[] = []  // the bitmap to start from: a label of a bitmap block (the Inspector gives the one drawn in the block, kept as label_base); none: rings',
  '// @in  multicolor: bool = false   // it is a multicolour bitmap (160 pixels a row, two bits each)',
];
const CYCLE_IN = '// @in  cycle:      byte[] = []    // the colour cycle of the source, when a script before this one gives one: it goes on as it is; none: no cycle';
const MOVED_OUTS = [
  '// @out picture:    bitmap         // the bitmap, under the block\'s label',
  '// @out cycle:      byte[]         // the colour cycle as it was given (none without one)',
];
/** the colours an animation cycles through, first those it starts with */
const COLORS = (c: readonly number[], names: string) =>
  `// @in  colors:     byte[4] = [${c.join(', ')}]  // the four colours the bands cycle through, 0 to 15: ${names}`;

/* ---- the picture and its cycle ---- */

const KIT: Record<Code, string[]> = {
  js: code(`
const { colors } = block.inputs;
if (colors.length !== 4 || colors.some(c => c > 15)) throw new Error("colors: 4 colours, each 0 to 15");
// the picture: 200 rows of 160 pixels, each 0 to 3 (a multicolour pixel is two wide). band(x, y) is a point's band:
// x and y from the middle, in pixels of a hires bitmap (320 × 200); its pixel is the band's whole number, round 0 to 3
const picture = band => {
  const rows = [];
  for (let y = 0; y < 200; y++) {
    let row = "";
    for (let x = 0; x < 160; x++) {
      const b = Math.floor(band(2 * x + 1 - 160, y + 0.5 - 100));
      row += ".123"[((b % 4) + 4) % 4];
    }
    rows.push(row);
  }
  return rows;
};
// the picture given, and its cycle: each step the colours a band on (a band shows the colour the one before it had)
const give = (rows, what) => {
  const cycle = [];
  for (let s = 0; s < 4; s++) {
    const c = v => colors[(v + 4 - s) % 4];
    cycle.push(c(0), c(1) * 16 + c(2), c(3));
  }
  block.output("picture", rows);
  block.output("cycle", cycle);
  print("a multicolour bitmap of " + what + " and its colour cycle of 4 steps" + (block.run ? "" : "${NOTE}"));
};`),
  py: code(`
import math

colors = list(block.inputs.colors)
if len(colors) != 4 or any(c > 15 for c in colors):
    raise ValueError("colors: 4 colours, each 0 to 15")

# the picture: 200 rows of 160 pixels, each 0 to 3 (a multicolour pixel is two wide). band(x, y) is a point's band:
# x and y from the middle, in pixels of a hires bitmap (320 × 200); its pixel is the band's whole number, round 0 to 3
def picture(band):
    rows = []
    for y in range(200):
        row = []
        for x in range(160):
            b = math.floor(band(2 * x + 1 - 160, y + 0.5 - 100))
            row.append(".123"[((b % 4) + 4) % 4])
        rows.append("".join(row))
    return rows

# the picture given, and its cycle: each step the colours a band on (a band shows the colour the one before it had)
def give(rows, what):
    cycle = []
    for s in range(4):
        def c(v):
            return colors[(v + 4 - s) % 4]
        cycle += [c(0), c(1) * 16 + c(2), c(3)]
    block.output("picture", rows)
    block.output("cycle", cycle)
    print(f"a multicolour bitmap of {what} and its colour cycle of 4 steps" + ("" if block.run else "${NOTE}"))`),
};

/* ---- the bitmap the one that takes one in starts from ---- */

const MOVE: Record<Code, string[]> = {
  js: code(`
const { source, multicolor } = block.inputs;
// the source's first bitmap (own), its 8000 bytes, when it has a pixel set
const given = source.length > 0 ? Array.from(source[0]) : [];
const own = given.some(v => v);
// else rings round the middle, as wide as ring says (multicolour: in its four pixel values). A bitmap's bytes go a
// cell of 8 × 8 pixels at a time, 40 cells a row of them: a pixel's byte is (y >> 3) * 320 + (x >> 3) * 8 + (y & 7)
const rings = () => {
  const b = new Array(8000).fill(0), wide = multicolor ? 2 : 1;
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320 / wide; x++) {
    const dx = (x + 0.5) * wide - 160, dy = y + 0.5 - 100;
    const p = Math.floor(Math.sqrt(dx * dx + dy * dy) / ring) % (multicolor ? 4 : 2);
    b[(y >> 3) * 320 + ((x * wide) >> 3) * 8 + (y & 7)] |= p << (multicolor ? 6 - 2 * (x & 3) : 7 - (x & 7));
  }
  return b;
};
const from = own ? given : rings();
// the colour cycle of the source (none: no cycle): it goes on as it is
const cycle = Array.from(block.inputs.cycle);
// the bitmap given, its 8000 bytes, and the cycle as it was given
const give = (picture, what) => {
  block.output("picture", picture);
  block.output("cycle", cycle);
  print(what + (cycle.length ? ", and its colour cycle" : "") + (block.run ? "" : "${NOTE}"));
};
const whose = own ? "the source's bitmap" : "a bitmap of rings (the source gives none)";`),
  py: code(`
import math

source, multicolor = block.inputs.source, block.inputs.multicolor
# the source's first bitmap (own), its 8000 bytes, when it has a pixel set
given = list(source[0]) if len(source) > 0 else []
own = any(given)

# else rings round the middle, as wide as RING says (multicolour: in its four pixel values). A bitmap's bytes go a
# cell of 8 × 8 pixels at a time, 40 cells a row of them: a pixel's byte is (y >> 3) * 320 + (x >> 3) * 8 + (y & 7)
def rings():
    b = [0] * 8000
    wide = 2 if multicolor else 1
    for y in range(200):
        for x in range(320 // wide):
            dx, dy = (x + 0.5) * wide - 160, y + 0.5 - 100
            p = math.floor(math.sqrt(dx * dx + dy * dy) / RING) % (4 if multicolor else 2)
            b[(y >> 3) * 320 + ((x * wide) >> 3) * 8 + (y & 7)] |= p << ((6 - 2 * (x & 3)) if multicolor else (7 - (x & 7)))
    return b

start = given if own else rings()
# the colour cycle of the source (none: no cycle): it goes on as it is
cycle = list(block.inputs.cycle)

# the bitmap given, its 8000 bytes, and the cycle as it was given
def give(picture, what):
    block.output("picture", picture)
    block.output("cycle", cycle)
    print(what + (", and its colour cycle" if cycle else "") + ("" if block.run else "${NOTE}"))

whose = "the source's bitmap" if own else "a bitmap of rings (the source gives none)"`),
};

interface BitmapAnim {
  name: string; title: string; about: string; boxTitle: string;
  /** it takes a bitmap in and gives one (no picture of bands and its cycle) */
  moves?: boolean;
  text: string[];
  decl: string[];
  settings: Record<Code, string[]>;
  body: Record<Code, string[]>;
}

const ANIMS: BitmapAnim[] = [
  {
    name: 'bitmap_tunnel', title: 'Bitmap animation: tunnel', boxTitle: 'A tunnel, a bitmap animation',
    about: 'A multicolour bitmap of a tunnel whose rings come towards you as its colours cycle, for a bitmap block of the Assembler (the Inspector\'s Script).',
    text: ['A tunnel: rings that get closer together towards its far end, so that', 'as the colours cycle they come towards you; twist winds them round it.'],
    decl: [
      '// @about A tunnel whose rings come towards you as the colours cycle: a multicolour bitmap and its cycle',
      COLORS([0, 6, 14, 3], 'black, blue, light blue, cyan'),
      '// @in  depth:      word = 600     // how deep it looks: a point r pixels from the middle is in band depth / r',
      '// @in  twist:      sbyte = 1      // how many times the rings wind round it (0: rings; less than 0: the other way)',
    ],
    settings: {
      js: ['const aspect = 1.4;         // how much wider than high it is (1: round)', 'const hole = 30;            // its far end: no rings nearer the middle than this, in pixels (nearer, they are thinner than a pixel)'],
      py: ['ASPECT = 1.4                # how much wider than high it is (1: round)', 'HOLE = 30                   # its far end: no rings nearer the middle than this, in pixels (nearer, they are thinner than a pixel)'],
    },
    body: {
      js: code(`
const { depth, twist } = block.inputs;
// the bands: fewer the farther from the middle (a negative band, so that they come out), wound round by twist
const rows = picture((x, y) => {
  const r = Math.max(hole, Math.sqrt((x / aspect) * (x / aspect) + y * y));
  return -depth / r + twist * 4 * Math.atan2(y, x) / (2 * Math.PI);
});
give(rows, "a tunnel");`),
      py: code(`
depth, twist = block.inputs.depth, block.inputs.twist

# the bands: fewer the farther from the middle (a negative band, so that they come out), wound round by twist
def band(x, y):
    r = max(HOLE, math.sqrt((x / ASPECT) * (x / ASPECT) + y * y))
    return -depth / r + twist * 4 * math.atan2(y, x) / (2 * math.pi)

give(picture(band), "a tunnel")`),
    },
  },
  {
    name: 'bitmap_spiral', title: 'Bitmap animation: spiral', boxTitle: 'A spiral, a bitmap animation',
    about: 'A multicolour bitmap of a spiral whose arms turn as its colours cycle, for a bitmap block of the Assembler (the Inspector\'s Script).',
    text: ['A spiral of a few arms: as the colours cycle its bands move out along', 'them, and the spiral seems to turn.'],
    decl: [
      '// @about A spiral whose arms turn as the colours cycle: a multicolour bitmap and its cycle',
      COLORS([0, 2, 10, 7], 'black, red, light red, yellow'),
      '// @in  arms:       byte = 3       // how many arms it has',
      '// @in  pitch:      byte = 48      // how far apart, in pixels, an arm\'s turns are',
    ],
    settings: {
      js: ['const clockwise = true;     // the arms wind clockwise going out (false: the other way)'],
      py: ['CLOCKWISE = True            # the arms wind clockwise going out (false: the other way)'],
    },
    body: {
      js: code(`
const { arms, pitch } = block.inputs;
if (pitch < 1) throw new Error("pitch: 1 pixel at least");
// the bands: 4 a pitch going out, and as many round it as the arms have
const rows = picture((x, y) => 4 * Math.sqrt(x * x + y * y) / pitch + (clockwise ? -1 : 1) * arms * 4 * Math.atan2(y, x) / (2 * Math.PI));
give(rows, "a spiral of " + arms + " arms");`),
      py: code(`
arms, pitch = block.inputs.arms, block.inputs.pitch
if pitch < 1:
    raise ValueError("pitch: 1 pixel at least")

# the bands: 4 a pitch going out, and as many round it as the arms have
def band(x, y):
    return 4 * math.sqrt(x * x + y * y) / pitch + (-1 if CLOCKWISE else 1) * arms * 4 * math.atan2(y, x) / (2 * math.pi)

give(picture(band), f"a spiral of {arms} arms")`),
    },
  },
  {
    name: 'bitmap_ripples', title: 'Bitmap animation: ripples', boxTitle: 'Ripples, a bitmap animation',
    about: 'A multicolour bitmap of ripples round drops in water, which spread as its colours cycle, for a bitmap block of the Assembler (the Inspector\'s Script).',
    text: ['Ripples round drops that fell in water, where chance put them (the seed', 'picks): as the colours cycle they spread. Each point takes the ring of', 'the drop nearest it, or (blend) the rings of all of them add up.'],
    decl: [
      '// @about Ripples round drops in water, which spread as the colours cycle: a multicolour bitmap and its cycle',
      COLORS([6, 14, 3, 1], 'blue, light blue, cyan, white'),
      '// @in  drops:      byte = 3       // how many drops fell',
      '// @in  width:      byte = 6       // how wide a ring\'s band is, in pixels',
      '// @in  seed:       word = 1       // where the chance starts: the same seed, the same drops',
    ],
    settings: {
      js: ['const blend = false;        // the rings of all the drops add up and cross (false: the nearest drop\'s)'],
      py: ['BLEND = False               # the rings of all the drops add up and cross (false: the nearest drop\'s)'],
    },
    body: {
      js: [...code(`
const { drops, width, seed } = block.inputs;
if (drops < 1) throw new Error("drops: 1 at least");
if (width < 1) throw new Error("width: 1 pixel at least");`), '', ...CHANCE.js, ...code(`
// where the drops fell, from the middle
const at = [];
for (let i = 0; i < drops; i++) at.push([(random() - 0.5) * 280, (random() - 0.5) * 160]);
// the bands: a point's distance from its drop (or from all of them), a band a width
const rows = picture((x, y) => {
  const d = at.map(([px, py]) => Math.sqrt((x - px) * (x - px) + (y - py) * (y - py)));
  return (blend ? d.reduce((a, b) => a + b, 0) : Math.min(...d)) / width;
});
give(rows, drops + " drops' ripples");`)],
      py: [...code(`
drops, width, seed = block.inputs.drops, block.inputs.width, block.inputs.seed
if drops < 1:
    raise ValueError("drops: 1 at least")
if width < 1:
    raise ValueError("width: 1 pixel at least")`), '', ...CHANCE.py, ...code(`

# where the drops fell, from the middle
at = []
for i in range(drops):
    at.append(((random() - 0.5) * 280, (random() - 0.5) * 160))

# the bands: a point's distance from its drop (or from all of them), a band a width
def band(x, y):
    d = [math.sqrt((x - px) * (x - px) + (y - py) * (y - py)) for px, py in at]
    total = 0
    for v in d:
        total += v
    return (total if BLEND else min(d)) / width

give(picture(band), f"{drops} drops' ripples")`)],
    },
  },
  {
    name: 'bitmap_plasma', title: 'Bitmap animation: plasma', boxTitle: 'A plasma, a bitmap animation',
    about: 'A multicolour bitmap of a plasma of waves added up, which flows as its colours cycle, for a bitmap block of the Assembler (the Inspector\'s Script).',
    text: ['A plasma: a few waves added up, across, aslant and round two points,', 'in bands from its lowest to its highest; as the colours cycle it flows.'],
    decl: [
      '// @about A plasma of waves added up, which flows as the colours cycle: a multicolour bitmap and its cycle',
      COLORS([11, 12, 15, 1], 'dark grey, grey, light grey, white'),
      '// @in  scale:      byte = 40      // how big its waves are, in pixels',
      '// @in  bands:      byte = 5       // how many times the four colours come between its lowest and its highest',
    ],
    settings: {
      js: ['const layers = 4;           // how many waves are added, 1 to 4: more, a busier plasma'],
      py: ['LAYERS = 4                  # how many waves are added, 1 to 4: more, a busier plasma'],
    },
    body: {
      js: code(`
const { scale, bands } = block.inputs;
if (scale < 1) throw new Error("scale: 1 pixel at least");
if (layers < 1 || layers > 4) throw new Error("layers: 1 to 4");
// the waves: across, aslant, and round two points
const waves = [
  (x, y) => Math.sin(x / scale),
  (x, y) => Math.sin((0.6 * x + y) / (0.9 * scale)),
  (x, y) => Math.sin(Math.sqrt((x - 60) * (x - 60) + (y + 30) * (y + 30)) / scale),
  (x, y) => Math.sin(Math.sqrt((x + 90) * (x + 90) + (y - 40) * (y - 40)) / (1.2 * scale)),
].slice(0, layers);
// the bands: their sum from its lowest (0) to its highest, the four colours bands times
const rows = picture((x, y) => {
  let sum = 0;
  for (const w of waves) sum += w(x, y);
  return (sum + layers) / (2 * layers) * 4 * bands;
});
give(rows, "a plasma of " + layers + " waves");`),
      py: code(`
scale, bands = block.inputs.scale, block.inputs.bands
if scale < 1:
    raise ValueError("scale: 1 pixel at least")
if LAYERS < 1 or LAYERS > 4:
    raise ValueError("layers: 1 to 4")
# the waves: across, aslant, and round two points
waves = [
    lambda x, y: math.sin(x / scale),
    lambda x, y: math.sin((0.6 * x + y) / (0.9 * scale)),
    lambda x, y: math.sin(math.sqrt((x - 60) * (x - 60) + (y + 30) * (y + 30)) / scale),
    lambda x, y: math.sin(math.sqrt((x + 90) * (x + 90) + (y - 40) * (y - 40)) / (1.2 * scale)),
][:LAYERS]

# the bands: their sum from its lowest (0) to its highest, the four colours bands times
def band(x, y):
    total = 0
    for w in waves:
        total += w(x, y)
    return (total + LAYERS) / (2 * LAYERS) * 4 * bands

give(picture(band), f"a plasma of {LAYERS} waves")`),
    },
  },
  {
    name: 'bitmap_waves', title: 'Bitmap animation: waves', boxTitle: 'Waves, a bitmap animation',
    about: 'A multicolour bitmap of bands bent into waves, which flow down as its colours cycle, for a bitmap block of the Assembler (the Inspector\'s Script).',
    text: ['Bands across the picture bent into waves: as the colours cycle they flow', 'down (counted down, up). cross bends them sideways too, as cloth.'],
    decl: [
      '// @about Bands bent into waves, which flow down as the colours cycle: a multicolour bitmap and its cycle',
      COLORS([6, 4, 14, 3], 'blue, purple, light blue, cyan'),
      '// @in  height:     byte = 12      // how high the waves are, in pixels up and down',
      '// @in  length:     byte = 80      // how long a wave is, in pixels',
      '// @in  width:      byte = 8       // how high a band is, in pixels',
    ],
    settings: {
      js: ['const cross = 0;            // a wave across the first, as many pixels sideways: a cloth (0: none)'],
      py: ['CROSS = 0                   # a wave across the first, as many pixels sideways: a cloth (0: none)'],
    },
    body: {
      js: code(`
const { height, length, width } = block.inputs;
if (length < 1 || width < 1) throw new Error("length and width: 1 pixel at least");
// the bands: a band a width down, bent up and down by the wave (and sideways by the one across)
const rows = picture((x, y) => (y + height * Math.sin(2 * Math.PI * (x + cross * Math.sin(2 * Math.PI * y / length)) / length)) / width);
give(rows, "waves");`),
      py: code(`
height, length, width = block.inputs.height, block.inputs.length, block.inputs.width
if length < 1 or width < 1:
    raise ValueError("length and width: 1 pixel at least")

# the bands: a band a width down, bent up and down by the wave (and sideways by the one across)
def band(x, y):
    return (y + height * math.sin(2 * math.pi * (x + CROSS * math.sin(2 * math.pi * y / length)) / length)) / width

give(picture(band), "waves")`),
    },
  },
  {
    name: 'bitmap_invert', title: 'Bitmap animation: bitmap inverted', boxTitle: 'A bitmap inverted (EOR), for a bitmap block', moves: true,
    about: 'The bitmap of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff for every pixel the other way round, $aa55 for a checkerboard), for a bitmap block of the Assembler. After another script in a series it inverts what that one made, and its colour cycle goes on.',
    text: ['The bitmap of the source inverted: each of its 8000 bytes EORed (xor)', 'with a byte of mask, which is a word: its first byte (the high one) for', 'the rows 0, 2, 4 …, its second (the low one) for the rows 1, 3, 5 ….', 'With $ffff every pixel is the other way round: set where it was not, not', 'set where it was (multicolour: pixel 3 for 0, 2 for 1, so the colours', 'change places). Another mask turns only the bits it has: $aa55 a', 'checkerboard, $ff00 every other row, $f0f0 the left half of every cell of', '8 pixels, $aaaa every other column. Done twice with the same mask, the', 'bitmap is as it was.'],
    decl: [
      '// @about The bitmap of the source inverted: every byte EORed (xor) with a mask of two bytes, one for every other row ($ffff: every pixel the other way round, $aa55: a checkerboard)',
      ...SOURCE_INS,
      '// @in  mask:       word = $ffff   // what the bytes are EORed with, a byte for every other row: $ffff turns every pixel round, $aa55 gives a checkerboard, $ff00 turns every other row',
    ],
    settings: {
      js: ['const ring = 8;             // how wide the rings are of the bitmap it starts from when it is given none, in pixels'],
      py: ['RING = 8                    # how wide the rings are of the bitmap it starts from when it is given none, in pixels'],
    },
    body: {
      js: code(`
const { mask } = block.inputs;
// the mask's two bytes: the first (the high one) for the rows 0, 2, 4 …, the second for the rows 1, 3, 5 …
const rowMask = row => (row & 1 ? mask & 255 : mask >> 8);
// every byte of the bitmap EORed with its row's byte of the mask: a cell's 8 bytes are its 8 rows
give(from.map((v, i) => v ^ rowMask(i & 7)), whose + " inverted (EOR $" + mask.toString(16).padStart(4, "0") + ")");`),
      py: code(`
mask = block.inputs.mask

# the mask's two bytes: the first (the high one) for the rows 0, 2, 4 …, the second for the rows 1, 3, 5 …
def row_mask(row):
    return mask & 255 if row & 1 else mask >> 8

# every byte of the bitmap EORed with its row's byte of the mask: a cell's 8 bytes are its 8 rows
give([v ^ row_mask(i & 7) for i, v in enumerate(start)], whose + " inverted (EOR $" + format(mask, "04x") + ")")`),
    },
  },
  {
    name: 'bitmap_mask', title: 'Bitmap animation: bitmap masked', boxTitle: 'A bitmap masked by a bitmap (AND, OR, XOR)', moves: true,
    about: 'The bitmap of the source with another bitmap as a mask over it, byte by byte: and (only what the mask covers stays), or (the mask is added) or xor (the pixels the mask covers are turned the other way round), for a bitmap block of the Assembler. After another script in a series it masks what that one made, and its colour cycle goes on.',
    text: ['The bitmap of the source put together with the bitmap mask, each of its', '8000 bytes with the byte at the same place. op says how:', '  and  a pixel stays only where the mask has one too: the bitmap is seen', '       through the mask', '  or   a pixel is set where either has one: the mask is drawn on it', '  xor  a pixel is turned the other way round where the mask has one', '       (EOR): done twice with the same mask, it is as it', '       was', 'mask is a label of a bitmap block of the source (its first bitmap). It', 'is 8000 bytes of the program too, as the source is: put it where there', 'is room. With no mask it is a disc in the middle. A multicolour bitmap', 'is masked bit by bit: draw the mask in colour 3 for whole pixels.'],
    decl: [
      '// @about The bitmap of the source with another bitmap as a mask over it: and (only what the mask covers stays), or (the mask is added) or xor (what the mask covers is turned the other way round)',
      ...SOURCE_INS,
      '// @in  mask:       bitmap[] = []  // the bitmap that is the mask: a label of a bitmap block; none: a disc in the middle',
      MASK_OP_IN,
    ],
    settings: {
      js: ['const ring = 8;             // how wide the rings are of the bitmap it starts from when it is given none, in pixels', 'const radius = 80;          // the disc that is the mask when none is given: its radius in pixels'],
      py: ['RING = 8                    # how wide the rings are of the bitmap it starts from when it is given none, in pixels', 'RADIUS = 80                 # the disc that is the mask when none is given: its radius in pixels'],
    },
    body: {
      js: code(`
const { mask, op } = block.inputs;
${MASK_OP.js}
// the disc round the middle, every bit of its pixels set (the bytes as the rings' are)
const disc = () => {
  const b = new Array(8000).fill(0), wide = multicolor ? 2 : 1;
  for (let y = 0; y < 200; y++) for (let x = 0; x < 320 / wide; x++) {
    const dx = (x + 0.5) * wide - 160, dy = y + 0.5 - 100;
    if (dx * dx + dy * dy <= radius * radius) b[(y >> 3) * 320 + ((x * wide) >> 3) * 8 + (y & 7)] |= multicolor ? 3 << (6 - 2 * (x & 3)) : 1 << (7 - (x & 7));
  }
  return b;
};
const over = mask.length ? Array.from(mask[0]) : disc();
give(from.map((v, i) => how(v, over[i])), whose + " " + op.toUpperCase() + " " + (mask.length ? "the mask" : "a disc (no mask is given)"));`),
      py: code(`
mask, op = block.inputs.mask, block.inputs.op
${MASK_OP.py}

# the disc round the middle, every bit of its pixels set (the bytes as the rings' are)
def disc():
    b = [0] * 8000
    wide = 2 if multicolor else 1
    for y in range(200):
        for x in range(320 // wide):
            dx, dy = (x + 0.5) * wide - 160, y + 0.5 - 100
            if dx * dx + dy * dy <= RADIUS * RADIUS:
                b[(y >> 3) * 320 + ((x * wide) >> 3) * 8 + (y & 7)] |= 3 << (6 - 2 * (x & 3)) if multicolor else 1 << (7 - (x & 7))
    return b

over = list(mask[0]) if len(mask) > 0 else disc()
give([how(v, m) for v, m in zip(start, over)], whose + " " + op.upper() + " " + ("the mask" if len(mask) > 0 else "a disc (no mask is given)"))`),
    },
  },
];

function template(a: BitmapAnim, lang: Code): ScriptTemplate {
  return animTemplate({
    ...a,
    text: a.moves ? [...MADE_MOVED, '', ...a.text, '', ...MOVED] : [...MADE, '', ...a.text],
    decl: a.moves ? [...a.decl, CYCLE_IN, ...MOVED_OUTS] : [...a.decl, ...OUTS],
    kitTitle: a.moves ? 'the bitmap to start from: the source\'s, or rings' : 'the picture: 200 rows of 160 pixels, each 0 to 3, by its bands',
    kit: a.moves ? MOVE : KIT,
  }, lang);
}

/** the bitmap animations in JavaScript, in the order the lists show them */
export const BITMAP_ANIM_JS: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'js'));
/** the same in Python, one for one */
export const BITMAP_ANIM_PY: readonly ScriptTemplate[] = ANIMS.map(a => template(a, 'py'));
