/* =====================================================================
 * Paint's tools for an AI client over MCP (spec 13.11): what each is called and takes, what it answers, and what paint_play and
 * paint_file are told to do. Seven of them: paint_picture, paint_look and paint_kit read; paint_draw and paint_edit change the
 * picture, each call as one step the user can undo; paint_play shows it; paint_file makes, opens, saves and exports.
 *
 * As everywhere in MCP nothing is changed here: paint_draw and paint_edit come back as a plan (mcp-paint-draw.ts,
 * mcp-paint-edit.ts) that the window carries out once the user has said yes.
 * ===================================================================== */
import { args, count, obj, type McpAnswer, type McpTool } from './mcp-base';
import { mcpPaintDraw, PNT_DRAWS, PNT_KEPT, pntProblems, pntSelOf, pntWithin, type McpPaintEnv, type McpPaintPlan, type McpPaintState } from './mcp-paint-draw';
import { mcpPaintEdit, PNT_EDITS, pntFormats } from './mcp-paint-edit';
import { MCP_PAINT_LIMITS as MAX, pntArea, PntArgs, pntColour, pntFrames, pntFrameWord, pntSaid } from './mcp-paint-form';
import { mcpPaintLook, mcpPaintPicture } from './mcp-paint-look';
import { MCP_LIBRARY_KINDS } from './mcp-library';
import { PICTURE_FILE_EXT } from './asm-picture-templates';
import { CHAR_COLS, CHAR_ROWS } from './c64/picture-chars';
import { CONV_DITHERS, CONV_FORMATS, convColors, convFormatName, convFormatsOf, type ConvFormat } from './c64/picture-convert';
import { MAT_LINE, matMaxCols, matMaxRows } from './c64/picture-sprites';
import { C64_COLOR_NAMES } from './script-screen';
import { EASES, PAINT_EFFECTS, playOrder } from './paint/anim';
import { BRUSH_STEPS, builtBrushes } from './paint/brush';
import { PAINT_RULES } from './paint/compile';
import { layerOf, newPaint, PAINT_MODE_LIST, PAINT_MODES, PAINT_NAME_MAX, paintField, paintKind, type PaintDoc } from './paint/doc';
import { GRADIENT_SHAPES, INK_PATTERNS, TIP_SHAPES } from './paint/draw';
import { paintSaves } from './paint/export';
import { animLayers, spriteAnimOf } from './paint/sprite-anim';
import { byBrightness, PAINT_PALETTES, paletteId, PALETTE_FORMATS, rampOf, rgbHex, type PaletteFormat, type PaintPalette } from './paint/palette';
import type { PaintSel } from './paint/select';

export { mcpPaintDraw, mcpPaintEdit, mcpPaintLook, mcpPaintPicture, type McpPaintEnv, type McpPaintPlan, type McpPaintState };
export type { McpPaintNow } from './mcp-paint-look';

// ---- what they take -----------------------------------------------------------------------------------------------
export const MCP_PAINT_PLAY = ['play', 'stop', 'show'] as const;
export const MCP_PAINT_FILE = ['new', 'open', 'frames', 'save', 'save_as', 'export', 'library', 'vice', 'ultimate', 'palette'] as const;
export const MCP_PAINT_EXPORT = ['c64', 'chars', 'screen', 'colors', 'sprites', 'layer', 'animation', 'prg', 'kickass', '64tass', 'png', 'gif', 'sheet'] as const;
export const MCP_PAINT_FROM = ['user', 'library', 'program', 'assembler'] as const;
export const MCP_PAINT_ABOUT = ['all', 'draw', 'edit', 'modes', 'brushes', 'palettes', 'advice'] as const;
export type McpPaintFrom = typeof MCP_PAINT_FROM[number];

const NUM = { type: 'number' }, INT = { type: 'integer' }, TEXT = { type: 'string' }, YES = { type: 'boolean' }, EITHER = { type: ['integer', 'string'] }, LIST = { type: ['string', 'array'], items: { type: ['integer', 'string'] } };
const pick = (of: readonly string[], description: string) => ({ type: 'string', enum: [...of], description });
const LAYER = { ...EITHER, description: 'The layer: its number from the front (1 is in front) or its name. Without it the one that is chosen in Paint' };
const FRAMES = { ...EITHER, description: 'The frames: 3, "1-8", "1-3,7", "all" or a clip\'s name. Without it the frame that is shown' };
const WITHIN = { ...TEXT, description: 'Only this part: "x,y,w,h", an SVG path ("M10 10 H50 V40 Z", its inside), or "selection", what the user has selected' };
const REASON = { ...TEXT, maxLength: MAX.reason, description: 'What you do and why, in a sentence the user reads when asked' };
const PICTURE = { ...YES, description: 'false: without the picture afterwards in the answer' };
/** what a step of paint_draw and the whole call can say */
const COMMON = {
  layer: LAYER, frames: FRAMES,
  origin: { ...TEXT, description: 'What places are counted from: "screen" (the default: the screen\'s pixels from the picture\'s corner), "layer" (the layer\'s own pixels from its corner), or a cell, in the layer\'s own pixels from that cell\'s corner and with nothing drawn outside of it: "sprite 3" (from 1, along the rows), "char 65" (of a charset), "cell 4,2" (across and down, from 0)' },
  within: WITHIN,
  on: { ...EITHER, description: 'Only where: "drawn" (something is drawn), "empty" (nothing is), or a colour (only where that is). "all" is the default' },
  into: pick(['both', 'first', 'second'], 'In ifli and mci, which show two pictures in turn: which of them'),
  mirror: pick(['none', 'left-right', 'up-down', 'both'], 'Drawn again in the mirror, about center'), turns: { ...INT, minimum: 1, maximum: 32, description: 'Drawn so many times around center, a turn in all' }, center: { ...TEXT, description: '"x,y" for mirror and turns; without it the middle of the picture, layer or cell (the screen\'s is "159.5,99.5")' },
  tile: { ...YES, description: 'What goes out at one side comes in at the other: for patterns that are to meet themselves' },
  drift: { ...TEXT, description: '"dx,dy": in each frame after the first it is drawn so much further on' },
  pattern: pick([...INK_PATTERNS.map(p => p.value), 'none'], 'How the dots of two colours lie (gradient alone takes none)'),
};
/** the same for the whole call */
const FOR_ALL = Object.fromEntries(Object.entries(COMMON).map(([k, v]) => [k, { ...v, description: 'For every step that does not say its own' }]));
const INKS = 'a colour, or two in dots, "6+14" (half of each) or "6+14:25" (a quarter of the second)';
const DRAWS = {
  do: { type: 'string', enum: Object.keys(PNT_DRAWS), description: Object.entries(PNT_DRAWS).map(([k, m]) => `${k}: ${m.what}${m.takes.length ? ` [${m.takes.join(', ')}]` : ''}`).join('. ') },
  x: { ...NUM, description: 'Where, with y: the upper left corner, or the middle of a stamp' }, y: NUM, w: { ...NUM, description: 'How wide and, in h, high' }, h: NUM,
  cx: { ...NUM, description: 'The middle, with cy' }, cy: NUM, r: { ...NUM, description: 'The radius, round on the screen' }, rx: { ...NUM, description: 'In place of r: across, with ry down' }, ry: NUM,
  at: { ...TEXT, description: 'In place of one place: several at once, "10,20 40,20 70,20"' },
  points: { ...TEXT, description: 'Places in order, "10,20 40,60 80,20"' },
  rows: { type: ['array', 'string'], items: TEXT, maxItems: MAX.rows, description: 'pixels: a text for each row, a sign for each pixel: 0-9 and a-f a colour, "." nothing, "?" as it is; "f{24}" is 24 of them. All as long. A row may begin with its number ("90: ..33..")' },
  stamp: { ...YES, description: 'pixels: "." leaves what is there, in place of emptying it' },
  color: { ...EITHER, description: `The colour of a line, a text, a brush, or of a shape's outline: ${INKS}. "none" erases` }, fill: { ...EITHER, description: 'A shape\'s inside, the same way' },
  size: { ...NUM, description: 'How thick a line is (1), how large a tip (shade and smear 8), or a text\'s letters (8 for the C64\'s own font)' }, tip: pick(TIP_SHAPES.map(t => t.value), 'The tip\'s shape'),
  round: { ...NUM, description: 'rect: corners rounded by so much' }, turn: { ...NUM, description: 'Turned clockwise, in degrees' },
  d: { ...TEXT, maxLength: 20_000, description: 'path: as in SVG, M L H V C S Q T A Z, large letters and small' }, holes: { ...YES, description: 'path: where it covers itself is a hole' },
  scale: { ...EITHER, description: 'So many times as large, or "2,1" across and down' },
  corners: { ...INT, description: 'star: how many (5)' }, inner: { ...NUM, description: 'star: how far out its inner corners are, 0.05 to 1 (0.4)' },
  brush: { ...TEXT, description: `A brush by its name: ${builtBrushes().map(b => b.name).join(', ')}, or one of the user's own (paint_kit)` },
  seed: { ...INT, description: 'What falls by chance falls otherwise with another number' }, along: { ...YES, description: 'brush: one place for each frame, on along the way' }, nth: { ...INT, description: 'stamp: which of the brush\'s pictures, from 1' },
  all: { ...YES, description: 'flood: that colour everywhere' }, diagonal: { ...YES, description: 'flood: on over corners too' }, seen: { ...YES, description: 'flood, piece: what is seen of all the layers, and not this layer alone' },
  colors: { ...LIST, description: 'gradient: the colours from one end to the other, "6 4 10 7"; shade: the row of shades to go along; picture: only these' },
  shades: { ...YES, description: 'gradient: between its two colours through the shades between them' }, shape: pick(GRADIENT_SHAPES.map(s => s.value), 'gradient: its shape'), strength: { ...NUM, description: 'gradient, picture: how much the dots mix, 0 to 1' }, flood: { ...TEXT, description: 'gradient: "x,y": only the area of one colour there' },
  text: { ...TEXT, maxLength: MAX.text, description: 'text: what it says; a new line where it has one' }, font: { ...TEXT, description: 'text: "c64" (the default), or another (paint_kit)' }, bold: YES,
  dots: { ...INT, description: 'spray: how many in all' }, by: { ...INT, description: 'shade: so many shades lighter, or darker with a minus' }, map: { ...TEXT, description: 'recolor: "6>14 2>10", or "none>6"' },
  from: { ...TEXT, description: 'piece: what is taken, "x,y,w,h"' }, from_layer: EITHER, from_frame: EITHER, flip: pick(['none', 'left-right', 'up-down', 'both'], 'piece, stamp: turned over'), move: { ...YES, description: 'piece: taken away where it was' },
  svg: { ...TEXT, maxLength: MAX.picture, description: 'picture: a whole <svg> with its viewBox; flat colours near the C64\'s come out cleanest' }, data: { ...TEXT, maxLength: MAX.picture, description: 'picture: a picture\'s file as base64' },
  fit: pick(['fit', 'fill', 'stretch'], 'picture: all of it in there (the default), the place filled, or both with its shape changed'), sharp: { ...YES, description: 'picture: each pixel takes the colour most of it has, without colours between at the edges (the default for svg)' }, dither: pick(CONV_DITHERS.map(d => d.value), 'picture: how colours are mixed (none for svg, floyd for data)'),
  brightness: { ...NUM, description: 'picture: -1 to 1, as contrast and saturation' }, contrast: NUM, saturation: NUM, gamma: { ...NUM, description: 'picture: 0.25 to 4' }, limits: { ...YES, description: 'picture: only colours that the cells have room for (true)' },
};
const EDITS = {
  do: { type: 'string', enum: Object.keys(PNT_EDITS), description: Object.entries(PNT_EDITS).map(([k, m]) => `${k}: ${m.what}${m.takes.length ? ` [${m.takes.join(', ')}]` : ''}`).join('. ') },
  layer: LAYER, frames: FRAMES, within: WITHIN, name: TEXT,
  background: EITHER, lines: { ...TEXT, description: 'picture: "y,h", the lines this background is for' }, border: EITHER, shared: { ...LIST, description: 'picture: the two (multicolour) or three (ECM) colours all characters share' }, sprite_colors: { ...LIST, description: 'picture: the two colours all multicolour sprites share' }, open_border: pick(['none', 'sides', 'ends', 'all'], 'picture: the border opened for sprites at the sides, above and below (ends), or all around'),
  mode: pick(PAINT_MODE_LIST.filter(m => m !== 'sprites'), 'mode: which'), format: pick(Object.keys(CONV_FORMATS), 'mode: the program whose kind of file it is saved as'),
  cols: INT, rows: INT, wide: { ...YES, description: 'Sprites twice as wide' }, tall: { ...YES, description: 'Sprites twice as high' },
  rgb: { ...LIST, description: 'palette: sixteen "#rrggbb", or some as "6=#3540a0"' }, brightness: NUM, contrast: NUM, saturation: NUM, gamma: NUM, hue: NUM, warmth: NUM,
  kind: pick(['drawing', 'hires', 'multicolor'], 'add_layer: drawn in, or of sprites'), over: { ...EITHER, description: 'add_layer: the layer it lies in front of' }, x: { ...INT, description: 'Sprites: where, with y, in the screen\'s pixels (negative in the border). Paint\'s window, and so the user, has the VIC\'s own numbers: x + 24 and y + 50' }, y: INT, behind: { ...YES, description: 'Sprites behind what is drawn in the picture' },
  visible: YES, locked: YES, still: { ...YES, description: 'A layer that is the same in every frame' }, multicolor: { ...YES, description: 'layer: its sprites multicolour or hires' }, colors: { ...LIST, description: 'layer, add_layer: two of its own in place of those all sprites share; effect: those it goes through; adjust: only these' },
  to: { ...INT, description: 'move_layer, move_frames: the number it gets' },
  at: { ...INT, description: 'add_frames: the number of the first new one' }, count: INT, copy_of: { ...EITHER, description: 'add_frames: the frame they are copies of' }, empty: { ...YES, description: 'add_frames: with nothing in them' }, time: { ...INT, description: 'Fiftieths of a second each is shown' }, clip: { ...TEXT, description: 'add_frames: the name of a clip they become' },
  way: { ...TEXT, description: 'clip, add_frames: loop, pingpong, back or once; effect: right, left, down or up' }, rename: TEXT,
  effect: pick(PAINT_EFFECTS.map(x => x.value), 'effect: which (paint_kit says what each does)'), amount: { ...NUM, description: 'effect: how far, in pixels; grow: from this much of its size' }, rounds: { ...INT, description: 'effect: how many times over' }, ease: pick(EASES.map(x => x.value), 'effect, move: how it goes, even or slowly at the ends'),
  dx: NUM, dy: NUM, turn: { ...NUM, description: 'move: degrees clockwise in all' }, size: { ...NUM, description: 'move: times as large at the end' }, keep: { ...YES, description: 'move: what is moved stays where it was too' },
  how: { ...TEXT, description: 'fix: "near", "bayer2", "bayer4", "bayer8", "checker", "lines", "noise", "sprites", "background" or "shared"' },
  dither: pick(CONV_DITHERS.map(d => d.value), 'adjust: how colours are mixed'), strength: NUM, sharpen: NUM, smooth: NUM, levels: { ...YES, description: 'adjust: from the darkest to the lightest there is' }, limits: YES,
  from: { ...TEXT, description: 'brush: the part it is made of, "x,y,w,h"' }, across: INT, down: INT, step: pick(BRUSH_STEPS.map(s => s.value), BRUSH_STEPS.map(s => `${s.value}: ${s.label.toLowerCase()}`).join('; ')), spacing: INT, scatter: INT, apart: YES,
};
const ASKED = 'Depending on the user\'s setting the change is refused, made at once, or shown to the user in Mimir first; give a reason.';

export const MCP_PAINT_TOOLS: readonly McpTool[] = [
  {
    name: 'paint_picture', title: 'Paint: the picture',
    description: 'The picture open in Paint, Mimir\'s drawing program for the C64, in words: its mode and size, its file, its background, border and shared colours, its layers (drawn in, or of sprites) with what each has, its frames and clips, what the user has selected, and where it has more colours than a C64 shows. Works with any project open: the picture is not part of the project. With layer: that layer frame by frame. Call it first, then paint_look.',
    inputSchema: obj({ layer: { ...EITHER, description: 'A layer, by its number from the front or its name, to see what each frame has in it' } }),
  },
  {
    name: 'paint_look', title: 'Paint: see the picture',
    description: [
      'See the picture in Paint as an image, larger than it is, as the C64 shows it or as it was drawn. grid puts lines at its cells and the numbers of its pixels at the edges: use it to find where things are, and look at a small area to see single pixels. Several frames come as one sheet, each with its number.',
      'pixels gives the exact pixels as text, in rows that paint_draw takes; cell says which colours a place has and has room for; data gives sprites or characters as .byte lines for a source.',
    ].join(' '),
    inputSchema: obj({
      frames: { ...EITHER, description: 'Which: 3, or several as a sheet, "1-8", "all" or a clip\'s name. Without it the one that is shown' }, layer: { ...EITHER, description: 'This layer alone, as it is drawn (by its number from the front, or its name)' },
      area: { ...TEXT, description: 'Only this part: "x,y,w,h" in the screen\'s pixels, "selection", or a cell: "sprite 3", "cell 4,2", "char 65"' },
      grid: { ...YES, description: 'Lines at the cells (8 × 8) or sprites, the pixels\' numbers, and a red corner at places with too many colours' }, scale: { ...INT, minimum: 1, maximum: MAX.scale, description: 'How many pixels for each of the screen\'s (as large as there is room for)' },
      as: pick(['c64', 'drawn'], 'c64: as it is shown there (the default); drawn: with the colours that there is no room for too'), border: { ...YES, description: 'With the border around it (when it is opened for sprites it is there)' }, into: pick(['both', 'first', 'second'], 'ifli and mci: one of the two pictures they show in turn'),
      pixels: { ...YES, description: `The pixels of the layer in the area as text (${MAX.pixels} at most)` }, cell: { ...TEXT, description: '"x,y": the cell and the sprites there, with their colours and what has no room' }, data: { ...YES, description: 'The layer\'s sprites, or the characters, as bytes' },
      picture: { ...YES, description: 'The image too, when pixels, cell or data is asked for' },
    }),
  },
  {
    name: 'paint_kit', title: 'Paint: what there is to draw with',
    description: 'What paint_draw and paint_edit can do, step by step, with the modes, brushes (Mimir\'s and the user\'s own), patterns, effects, fonts and palettes there are, the sixteen colours with their shades from dark to light, and how a good picture is made within the C64\'s limits. Read it once before a larger picture.',
    inputSchema: obj({ about: pick(MCP_PAINT_ABOUT, 'Only this part of it') }),
  },
  {
    name: 'paint_draw', title: 'Paint: draw', write: true,
    description: [
      'Draw in the picture open in Paint: a list of steps done in order with Paint\'s own tools, from single pixels to whole pictures written as SVG. All of a call is one step the user can undo, and all or nothing: if anything in it is wrong nothing is drawn, and the answer lists all that is wrong. The answer shows the picture afterwards: look at it and go on.',
      `Places are the screen's pixels, x first: 0,0 is the upper left corner and 319,199 the lower right; sprites can lie outside of it, in the border. A multicolour pixel is two wide, so 20 and 21 are the same one; with origin "layer" or "sprite 1" places are counted in the layer's own pixels. Colours are ${C64_COLOR_NAMES.map((n, i) => `${i} ${n}`).join(', ')}, or "none": see-through.`,
      'Small things (sprites, characters, details) are best written as pixels: {"do": "pixels", "origin": "sprite 1", "rows": ["....11....", "...1221..."]}. Large ones as shapes, paths, gradients and brushes, or as one svg. What every step has alike (layer, frames, origin …) can be said once for the call.',
      ASKED,
    ].join(' '),
    inputSchema: obj({
      steps: { type: 'array', minItems: 1, maxItems: MAX.steps, description: 'What is drawn, in order', items: obj({ ...DRAWS, ...COMMON }, ['do']) },
      ...FOR_ALL, rule: pick(PAINT_RULES.map(r => r.value), `For cells with more colours than they have room for: ${PAINT_RULES.map(r => `${r.value}: ${r.what.replace(/^./, c => c.toLowerCase())}`).join('; ')}. free is the default`),
      picture: PICTURE, reason: REASON,
    }, ['steps']),
  },
  {
    name: 'paint_edit', title: 'Paint: layers, frames and colours', write: true,
    description: [
      'Change the picture open in Paint beside what is drawn in it: its background and border, mode and size, palette, layers, frames, clips, effects and movements over frames, places with too many colours put right, a dither or a tone over what is drawn, and brushes of its own. A list of steps done in order, all as one step the user can undo, and all or nothing. Layers and frames have the numbers they have when a step is reached: a name is safer than a number for a layer.',
      'With undo: true alone, your own last change in Paint is taken back, as long as nothing was done after it.',
      ASKED,
    ].join(' '),
    inputSchema: obj({ steps: { type: 'array', minItems: 1, maxItems: MAX.steps, description: 'What is changed, in order', items: obj(EDITS, ['do']) }, undo: { ...YES, description: 'true, alone in the call: your last change is taken back' }, picture: PICTURE, reason: REASON }),
  },
  {
    name: 'paint_play', title: 'Paint: show the user', act: true,
    description: 'Show the user something in Paint: play its animation or a clip, stop it, or go to a frame, a layer or a part of the picture, which can be selected for them. It changes nothing in the picture, and is refused only when the user has set Mimir to read only. You cannot see it move: paint_look shows the frames.',
    inputSchema: obj({
      do: pick(MCP_PAINT_PLAY, 'play: the clip that is chosen, or the one in clip, round and round as it is set; stop: stand still; show: go to frame, layer or select'),
      clip: { ...TEXT, description: 'A clip\'s name, or "all" for all the frames' }, frame: { ...INT, minimum: 1, description: 'show: this frame' }, layer: { ...EITHER, description: 'show: this layer is the one that is chosen' },
      select: { ...TEXT, description: 'show: "x,y,w,h" or an SVG path is selected and brought into view; "none": nothing is selected' },
    }, ['do']),
  },
  {
    name: 'paint_file', title: 'Paint: files', write: true,
    description: [
      'Make, open, save and export what is in Paint. new: an empty picture in a mode and size. open: a picture from the library, from the program that is open in Mimir (graphics at an address), from a file of the open Assembler project, or a file the user picks. frames: files the user picks become frames. save and save_as: Paint\'s own file, or the C64 file it came from. export: a C64 file (c64: the mode\'s own kind, as Koala; chars, screen, colors, sprites, or one layer of sprites), a program that shows it (prg) or its source (kickass, 64tass), or a PNG, a GIF or a sheet of the frames.',
      'library: into the user\'s library. vice and ultimate: shown in VICE, or on the user\'s C64 Ultimate (what runs there is ended). palette: the palette as a file, or sent to the C64 Ultimate.',
      'The user chooses where a file goes in Mimir\'s own dialog; only export can name a file, in the folder of the Assembler project that is open. A picture with unsaved changes is never lost: the user is asked first.',
    ].join(' '),
    inputSchema: obj({
      do: pick(MCP_PAINT_FILE, 'What is done'),
      mode: pick(PAINT_MODE_LIST, `new: ${PAINT_MODE_LIST.map(m => `${m}: ${PAINT_MODES[m].label.toLowerCase()}`).join('; ')}`), format: pick(Object.keys(CONV_FORMATS), 'new: the kind of file of a bitmap mode (the usual one)'), name: { ...TEXT, maxLength: PAINT_NAME_MAX, description: 'new: what it is called; open: the name of the library\'s item, or of the Assembler project\'s file' },
      cols: { ...INT, description: 'new: characters or sprites across' }, rows: { ...INT, description: 'new: and down' }, charset: { ...YES, description: 'new: the characters themselves, each in its place, in place of a screen of them' },
      hires: { ...INT, description: 'new, sprites: how many layers of hires ones (1)' }, multicolor: { type: ['integer', 'boolean'], description: 'new, sprites: and of multicolour ones, behind them (1); open, program: true or false (as the VIC is set)' }, wide: YES, tall: YES, whole: { ...YES, description: 'new, sprites: over the whole screen and its borders' },
      background: EITHER, border: { type: ['integer', 'string', 'boolean'], description: 'new: the border\'s colour; export: true, a PNG or a GIF with the border around it' }, open_border: pick(['none', 'ends', 'all'], 'new: the border opened for sprites'), palette: { ...TEXT, description: 'new: a palette by its name (the one this picture has)' },
      from: pick(MCP_PAINT_FROM, 'open: where from (user: they pick a file)'), address: { ...EITHER, description: 'open, from "program": an address or a name in the sprites, the charset or the bitmap' }, kind: pick(MCP_LIBRARY_KINDS, 'open, from "program": the bytes from address on are this, whatever block they are in'), end: { ...EITHER, description: 'open, with kind: the address after the last byte' }, screen: { ...EITHER, description: 'open, a bitmap: where its screen is (where Mimir finds it)' }, color_ram: EITHER,
      as: pick([...MCP_PAINT_EXPORT, ...PALETTE_FORMATS.map(p => p.value), 'ultimate'], 'export: what it becomes (animation: its sprites, all the frames and clips of them, as a .msan that the macro of the Assembler\'s template Sprite animation macro plays in a program); palette: the kind of file (vpl for VICE), or ultimate'), layer: { ...EITHER, description: 'export as layer or animation: which layer of sprites (an animation is of all of them without it)' }, frames: { ...EITHER, description: 'export, vice, ultimate: which frames (c64 files: one each). Without it the frame that is shown, and for what moves all of the clip' },
      scale: { ...INT, minimum: 1, maximum: 8, description: 'export: a PNG or a GIF so many times as large (2)' }, clear: { ...YES, description: 'export: see-through where nothing is drawn' }, loop: { ...YES, description: 'export, vice, ultimate: round and round (true)' }, fast: { ...YES, description: 'a program: all frames in memory, each comes at once' }, across: { ...INT, minimum: 1, maximum: 64, description: 'export, sheet: so many in a row' },
      file: { ...TEXT, description: 'export: a file in the folder of the Assembler project that is open ("gfx/title.kla"), in place of asking the user where' }, replace: { ...YES, description: 'export: file may take the place of one that is there' }, keep: { ...YES, description: 'palette, ultimate: it is kept on the device, and not only for now' }, reason: REASON,
    }, ['do']),
  },
];
/** the properties a step of paint_draw and of paint_edit has, for what holds them against what the steps take */
export const MCP_PAINT_STEPS: Readonly<Record<'draw' | 'edit', readonly string[]>> = { draw: Object.keys({ ...DRAWS, ...COMMON }), edit: Object.keys(EDITS) };

// ---- what there is ------------------------------------------------------------------------------------------------
const upper = (t: string): string => t.replace(/^./, c => c.toUpperCase());
/** paint_kit: what there is to draw with, and how a picture is put together. */
export function mcpPaintKit(input: unknown, st: McpPaintState, env: Pick<McpPaintEnv, 'brushes' | 'palettes' | 'fonts'>): McpAnswer {
  const problems: string[] = [], about = new PntArgs(args(input), why => problems.push(why)).one('about', MCP_PAINT_ABOUT, 'all'), d = st.doc, p = d.palette, out: string[] = [], on = (k: typeof MCP_PAINT_ABOUT[number]): boolean => about === 'all' || about === k;
  if (!about) return { text: problems.join('\n'), isError: true };
  const part = (title: string, lines: readonly string[]): void => { out.push(...(out.length ? [''] : []), title, ...lines); };
  if (on('advice')) part('HOW A PICTURE IS MADE', [
    '- Choose the mode by what it is: mc for most pictures (160 × 200, in each cell of 8 × 8 of the screen\'s pixels the background and three colours), hires for fine lines and text (two colours a cell), mctext for screens of a game that scroll, sprites for what moves. fli, afli and ifli have more colours but leave a program no time for anything else.',
    '- Large first: the background, the large areas, light and shadow, then details, then single pixels. Look at it after each call (paint_look), with grid to place things, and with a small area to see pixels.',
    `- Light comes from one side, the upper left as a rule. A thing has three or four shades of a row below, an edge that is darker than it is, and no outline where it meets the light. From dark to light: ${byBrightness(p).join(' ')}.`,
    '- Dots of two colours work when they are near each other in lightness (6+11, 14+12, 15+7); far apart they are only noise. Dither large areas (sky, water, ground), and never small things.',
    '- A cell with too many colours keeps them all in Paint, and the C64 shows the nearest it has room for. Plan for it: let edges between colours fall on multiples of 8, use one dark colour for all outlines, put what does not fit in a layer of sprites. rule "near" keeps to the room as you draw; paint_edit\'s fix puts it right afterwards.',
    '- Sprites: 24 × 21 pixels of one colour, or multicolour 12 × 21 with pixels two wide, two colours that all share and one of their own. Eight on a line. Write them as pixels; a hires one on top of a multicolour one gives it fine outlines.',
    '- svg is good for large, flat shapes with curves: make its viewBox "0 0 320 200" and its units are the screen\'s pixels. Use the sixteen colours below by their hex numbers, and nothing thinner than two units.',
    '- Animation: paint_edit add_frames (copies of the frame before), then draw only what is another in each. move and effect go over frames by themselves; brushes as Fire and Water are animated when they are drawn in several frames. 4 to 8 frames are enough for most things; time 5 is ten a second.',
  ]);
  if (on('palettes')) {
    const rows = [...new Set(Array.from({ length: 16 }, (_, c) => rampOf(p, c).join(' ')))], lines = (name: string, rgb: ReturnType<typeof convColors>, more = ''): string => `"${name}"${more}: ${rgb.map((c, i) => `${i} ${rgbHex(c)}`).join(', ')}`, own = env.palettes, used = own.some(q => paletteId(q) === p) || PAINT_PALETTES.some(q => q.id === p);
    part(`COLOURS, as the picture's palette has them (${d.paletteName || PAINT_PALETTES.find(q => q.id === p)?.name || 'one of its own'})`, [convColors(p).map((c, i) => `${i} ${C64_COLOR_NAMES[i]} ${rgbHex(c)}`).join(', '), `Rows of shades, from dark to light: ${rows.join(' | ')}`]);
    part('PALETTES (paint_edit: palette)', [...PAINT_PALETTES.map(q => lines(q.name, convColors(q.id), ' (Mimir\'s)')), ...own.map(q => lines(q.name, q.rgb, ' (the user\'s own)')), ...(used ? [] : ['The picture has a palette of its own that is in no list.'])]);
  }
  if (on('draw')) part('paint_draw, its steps', [...Object.entries(PNT_DRAWS).map(([k, m]) => `- ${k}: ${m.what}. Takes ${m.takes.join(', ') || 'nothing of its own'}${m.all ? '; layer can be "all"' : ''}`), `Dots of two colours (pattern): ${INK_PATTERNS.map(x => `${x.value} (${x.label.toLowerCase()})`).join(', ')}.`, `Gradients: ${GRADIENT_SHAPES.map(s => s.value).join(', ')}. Tips: ${TIP_SHAPES.map(s => s.value).join(', ')}. Dithers: ${CONV_DITHERS.map(x => x.value).join(', ')}.`, `Fonts: ${env.fonts.join(', ')}.`]);
  if (on('edit')) part('paint_edit, its steps', [...Object.entries(PNT_EDITS).map(([k, m]) => `- ${k}: ${m.what}. Takes ${m.takes.join(', ') || 'nothing of its own'}`), 'Effects:', ...PAINT_EFFECTS.map(x => `- ${x.value}: ${x.what}${x.amount ? `; amount: ${x.amount.label.toLowerCase()}, ${x.amount.min} to ${x.amount.max}, ${x.amount.start} when left out` : ''}${x.way ? '; way' : ''}${x.rounds ? '; rounds' : ''}${x.colours ? '; colors' : ''}`)]);
  if (on('brushes')) part('BRUSHES (paint_draw: brush, stamp, flood)', [...builtBrushes().map(b => [b, 'Mimir\'s'] as const), ...env.brushes.map(b => [b, 'the user\'s own'] as const)].map(([b, whose]) => `- "${b.name}" (${whose}): ${b.w} × ${b.h} pixels${b.frames.length > 1 ? `, ${b.frames.length} pictures` : ''}${b.ink != null ? `, ${pntColour(b.ink)} when no color is said` : ', in its own colours'}`));
  if (on('modes')) part('MODES (paint_file: new, paint_edit: mode)', PAINT_MODE_LIST.map(m => `- ${m}: ${PAINT_MODES[m].label}. ${upper(PAINT_MODES[m].what)}.${PAINT_MODES[m].kind === 'picture' ? ` Formats: ${pntFormats(m)}.` : PAINT_MODES[m].char === 'multi' ? ' It is drawn in as 8 × 8 all the same: each of those 4 is two alike in paint_draw\'s rows.' : ''}`));
  return { text: out.join('\n') };
}

// ---- what paint_play and paint_file are to do ---------------------------------------------------------------------
type Wrongs = { problems: string[] };
/** what paint_play shows: null what is left as it is */
export interface McpPaintShow { do: typeof MCP_PAINT_PLAY[number]; clip: number | null; frame: number | null; layer: string | null; sel: PaintSel | null | undefined; text: string }
export function mcpPaintShow(st: McpPaintState, input: unknown): McpPaintShow | Wrongs {
  const problems: string[] = [], a = new PntArgs(args(input), why => problems.push(why)), d = st.doc, what = a.one('do', MCP_PAINT_PLAY), said: string[] = [];
  let clip: number | null = null, frame: number | null = null, sel: PaintSel | null | undefined;
  const l = a.has('layer') ? a.layer('layer', d) : null;
  if (a.has('clip')) {
    const n = a.text('clip', PAINT_NAME_MAX);
    clip = n?.toLowerCase() === 'all' ? -1 : d.clips.findIndex(c => c.name.toLowerCase() === n?.toLowerCase());
    if (n && clip < 0 && n.toLowerCase() !== 'all') a.wrong('clip')(`there is no clip called "${n}": ${d.clips.length ? d.clips.map(c => `"${c.name}"`).join(', ') : 'the picture has none'}`);
    else if (n) said.push(clip < 0 ? 'all the frames' : `the clip "${d.clips[clip].name}"`);
  }
  if (a.has('frame')) { const n = a.whole('frame', 1, d.frames.length); if (n != null) { frame = n - 1; said.push(`frame ${n}`); } }
  if (l) said.push(`layer "${l.name}"`);
  if (a.has('select')) {
    if (typeof a.v.select === 'string' && a.v.select.trim().toLowerCase() === 'none') { sel = null; said.push('nothing selected'); } else {
      const w = pntWithin(new PntArgs({ within: a.v.select }, why => problems.push(why.replace(/^within/, 'select'))), st.sel);
      if (w !== 'wrong' && w) { sel = pntSelOf(d, l ?? layerOf(d, st.layer) ?? d.layers[0], frame ?? st.frame, 'area' in w ? null : w) ?? undefined; if (sel && 'path' in w) sel = trimmed(sel); if ('area' in w) { const q = w.area; sel = { x: Math.round(q.x), y: Math.round(q.y), w: Math.max(1, Math.round(q.w)), h: Math.max(1, Math.round(q.h)), on: new Uint8Array(Math.max(1, Math.round(q.w)) * Math.max(1, Math.round(q.h))).fill(1) }; } said.push(sel ? `${pntArea(sel)} selected` : 'the selection'); }
    }
  }
  if (what === 'play' && d.frames.length < 2) problems.push('do: there is one frame, and nothing to play (paint_edit: add_frames)');
  if (what === 'show' && !said.length && !problems.length) problems.push('do: show what? frame, layer, clip or select');
  return problems.length || !what ? { problems } : { do: what, clip, frame, layer: l?.id ?? null, sel, text: said.join(', ') };
}

/** a selection with nothing around it that is not selected */
function trimmed(s: PaintSel): PaintSel | null {
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < s.h; y++) for (let x = 0; x < s.w; x++, i++) if (s.on[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) on.set(s.on.subarray((y + y0) * s.w + x0, (y + y0) * s.w + x0 + w), y * w);
  return { x: s.x + x0, y: s.y + y0, w, h, on };
}
/** what is exported or shown, and how */
export interface McpPaintOut { frames: number[]; scale: number; border: boolean; clear: boolean; loop: boolean; across: number; /** a program has all the frames in memory */ fast: boolean }
export type McpPaintOrder =
  | { do: 'new'; doc: PaintDoc; text: string }
  | { do: 'open'; from: McpPaintFrom; name: string; /** from the program: what of it, as an item of library_add says it */ item: Record<string, unknown> | null }
  | { do: 'frames' } | { do: 'save' } | { do: 'save_as' } | { do: 'library' }
  | { do: 'export'; /** the ids of paintSaves (several: the parts of a layer), or what a program, a source or a picture is called */ ids: string[]; as: typeof MCP_PAINT_EXPORT[number]; ext: string; label: string; how: McpPaintOut; file: string; replace: boolean }
  | { do: 'vice' | 'ultimate'; how: McpPaintOut }
  | { do: 'palette'; to: PaletteFormat | 'ultimate'; keep: boolean };
/** the frames that are played: a clip's as they come, or those that are named */
function outOf(a: PntArgs, st: McpPaintState, moves: boolean): McpPaintOut | null {
  const d = st.doc, clip = d.clips[st.clip] ?? null, frames = a.has('frames') ? a.frames('frames', d) : moves ? playOrder(d, clip).frames.slice() : [Math.min(st.frame, d.frames.length - 1)], scale = a.whole('scale', 1, 8, 2), across = a.whole('across', 1, 64, Math.min(8, Math.ceil(Math.sqrt(frames?.length ?? 1)))), loop = a.yes('loop', clip && moves && !a.has('frames') ? playOrder(d, clip).loop : true);
  // (a clip that is named goes as the clip does: there and back, or backwards)
  const named = typeof a.v.frames === 'string' ? d.clips.find(c => c.name.toLowerCase() === (a.v.frames as string).trim().toLowerCase()) : undefined;
  return frames && scale != null && across != null ? { frames: named && moves ? playOrder(d, named).frames.slice() : frames, scale, across, loop: named && !a.has('loop') ? playOrder(d, named).loop : loop, border: a.v.border === true && paintField(d).border, clear: a.yes('clear'), fast: a.yes('fast') } : null;
}
const SHOWN: Record<string, { ext: string; label: string; moves: boolean }> = { prg: { ext: 'prg', label: 'a program', moves: true }, kickass: { ext: 'asm', label: 'source for Kick Assembler', moves: true }, '64tass': { ext: 'asm', label: 'source for 64tass', moves: true }, png: { ext: 'png', label: 'a PNG', moves: false }, gif: { ext: 'gif', label: 'an animated GIF', moves: true }, sheet: { ext: 'png', label: 'a PNG of the frames', moves: true } };
/** what says which graphics of the program are opened */
const OF_PROGRAM = ['address', 'kind', 'end', 'multicolor', 'screen', 'color_ram', 'background'] as const;
const TAKES: Record<typeof MCP_PAINT_FILE[number], readonly string[]> = {
  new: ['mode', 'format', 'name', 'cols', 'rows', 'charset', 'hires', 'multicolor', 'wide', 'tall', 'whole', 'background', 'border', 'open_border', 'palette'], open: ['from', 'name', ...OF_PROGRAM], frames: [], save: [], save_as: [], library: [],
  export: ['as', 'layer', 'frames', 'scale', 'border', 'clear', 'loop', 'across', 'fast', 'file', 'replace'], vice: ['frames', 'loop', 'fast'], ultimate: ['frames', 'loop', 'fast'], palette: ['as', 'keep'],
};
/** A file of the Assembler project's folder that is written, as it is named there: inside of it, and of the kind that is written
 *  (nothing that runs on the user's computer is written by that name). null: it is none, and why is said. */
function fileOf(a: PntArgs, ext: string, more: readonly string[]): string | null {
  if (!a.has('file')) return '';
  const t = (a.text('file', 260) ?? '').trim().replace(/\\/g, '/'), all = [...new Set([ext, ...more])], name = t.slice(t.lastIndexOf('/') + 1), own = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  if (!t) return null;
  if (/^\/|^[a-z]:|(^|\/)\.{1,2}(\/|$)|(^|\/)\.git(\/|$)|[\u0000-\u001f<>:"|?*]|\/\/|\/$/i.test(t)) { a.wrong('file')(`${pntSaid(t)} is no file in the project's folder: its path from there, as "gfx/title.${ext}"`); return null; }
  if (own && !all.includes(own)) { a.wrong('file')(`a .${own} file is none of these: ${all.map(x => `.${x}`).join(', ')}`); return null; }
  return own ? t : `${t}.${ext}`;
}
/** What paint_file is to do, read; or all that is wrong with it. */
export function mcpPaintOrder(st: McpPaintState, input: unknown, palettes: readonly PaintPalette[]): McpPaintOrder | Wrongs {
  const problems: string[] = [], a = new PntArgs(args(input), why => problems.push(why)), d = st.doc, what = a.one('do', MCP_PAINT_FILE);
  if (!what) return { problems };
  const odd = Object.keys(a.v).filter(k => a.has(k) && !['do', 'reason', ...TAKES[what]].includes(k));
  if (odd.length) problems.push(`${what} takes no ${odd.join(', ')}${TAKES[what].length ? ` (it takes ${TAKES[what].join(', ')})` : ''}`);
  const done = (o: McpPaintOrder | null): McpPaintOrder | Wrongs => (problems.length || !o ? { problems: pntProblems(problems) } : o);
  if (what === 'new') return done(newOf(a, palettes, d));
  if (what === 'open') {
    const from = a.one('from', MCP_PAINT_FROM, a.has('address') ? 'program' : 'user'), name = a.has('name') ? a.text('name', 260) : '', item = Object.fromEntries(OF_PROGRAM.filter(k => a.has(k)).map(k => [k, a.v[k]]));
    if (from === 'library' || from === 'assembler') { if (!name) a.wrong('name')(from === 'library' ? 'the name of the library\'s item' : 'the file, as asm_read lists it ("gfx/title.kla")'); } else if (name) a.wrong('name')(from === 'user' ? 'the user picks the file: a name is for the library\'s and the Assembler project\'s' : 'the program\'s graphics are at an address');
    if (from === 'program' && !a.has('address')) a.wrong('address')('where the graphics are: an address, or a name of the program (blocks lists them)');
    if (from !== 'program') for (const k of Object.keys(item)) a.wrong(k)('it is for from: "program"');
    return done(from && name != null ? { do: 'open', from, name, item: from === 'program' ? item : null } : null);
  }
  if (what === 'vice' || what === 'ultimate') { const how = outOf(a, st, true); return done(how && { do: what, how }); }
  if (what === 'palette') { const to = a.one('as', [...PALETTE_FORMATS.map(p => p.value), 'ultimate'] as (PaletteFormat | 'ultimate')[], 'vpl'); if (a.has('keep') && to !== 'ultimate') a.wrong('keep')('it is for as: "ultimate"'); return done(to && { do: what, to, keep: a.yes('keep') }); }
  if (what !== 'export') return done({ do: what });
  // --- export
  const as = a.one('as', MCP_PAINT_EXPORT, 'c64'), shown = as && SHOWN[as], how = outOf(a, st, !!shown?.moves);
  if (a.has('replace') && !a.has('file')) a.wrong('replace')('it is for file');
  if (a.has('layer') && as !== 'layer' && as !== 'animation') a.wrong('layer')('it is for as: "layer" and "animation"');
  if (a.has('fast') && as !== 'prg' && as !== 'kickass' && as !== '64tass') a.wrong('fast')('it is for a program or its source: as "prg", "kickass" or "64tass"');
  if (a.has('frames') && as === 'animation') a.wrong('frames')('an animation has all of them, and the clips: Paint\'s clips are what a program plays parts of it by');
  if (!as || !how) return done(null);
  if (!shown) for (const k of ['scale', 'clear', 'loop', 'across', 'border']) if (a.has(k)) a.wrong(k)(`it is for a PNG or a GIF, and a ${as} file has none`);
  const made = (ids: string[], ext: string, label: string, more: readonly string[]): McpPaintOrder | Wrongs => { const file = fileOf(a, ext, more); return done(file == null ? null : { do: what, as, ids, ext, label, how, file, replace: a.yes('replace') }); };
  if (shown) return made([as], shown.ext, shown.label, shown.ext === 'asm' ? ['s', 'a', 'inc', 'src'] : []);
  const saves = paintSaves(d).filter(s => s.id !== 'paint'), id = as === 'colors' ? 'colours' : as;
  if (as === 'layer') {
    const l = a.has('layer') ? a.layer('layer', d) : layerOf(d, st.layer), mine = l ? saves.filter(s => s.id === `layer:${l.id}` || s.id.startsWith(`layer:${l.id}.`)) : [];
    if (l && !mine.length) a.wrong('layer')(d.mat ? 'the layers of a picture of sprites are saved together: as c64 or sprites' : !l.sprites ? `"${l.name}" has no sprites: as c64 saves what is drawn` : `"${l.name}" is hidden`);
    return mine.length ? made(mine.map(s => s.id), mine[0].ext, `the sprites of "${l!.name}"`, []) : done(null);
  }
  if (as === 'animation') {
    const l = a.has('layer') ? a.layer('layer', d) : null, anims = saves.filter(s => s.id.startsWith('anim')), mine = l ? anims.find(s => s.id === `anim:${l.id}`) ?? (animLayers(d).length === 1 && animLayers(d)[0].id === l.id ? anims[0] : undefined) : a.has('layer') ? undefined : anims[0];
    if (!anims.length) a.wrong('as')('it has no sprites that are seen: an animation is of sprites');
    else if (l && !mine) a.wrong('layer')(d.mat ? 'the layers of a picture of sprites are one animation: leave layer out' : !l.sprites ? `"${l.name}" has no sprites` : `"${l.name}" is hidden`);
    const anim = mine ? spriteAnimOf(d, l?.id) : null, problem = anim && 'problem' in anim ? anim.problem : null;
    if (problem) a.wrong('as')(`there is no sprite animation in it: ${problem}`);
    how.frames = [0];
    return mine && !problem ? made([mine.id], mine.ext, `a sprite animation${l ? ` of "${l.name}"` : ''}`, []) : done(null);
  }
  const one = saves.find(s => s.id === id);
  if (!one) a.wrong('as')(`${PAINT_MODES[d.mode].label}${d.sheet ? ' (a charset)' : ''} has no ${as}: ${[...saves.filter(s => !/^(layer:|anim)/.test(s.id)).map(s => (s.id === 'colours' ? 'colors' : s.id)), ...(saves.some(s => s.id.startsWith('layer:')) ? ['layer'] : []), ...(saves.some(s => s.id === 'anim') ? ['animation'] : []), ...Object.keys(SHOWN)].join(', ')}`);
  return one ? made([one.id], one.ext, one.label, as === 'c64' ? (d.format ? PICTURE_FILE_EXT[d.format] : []) : ['bin']) : done(null);
}
/** the picture paint_file's new makes */
function newOf(a: PntArgs, palettes: readonly PaintPalette[], was: PaintDoc): McpPaintOrder | null {
  const mode = a.one('mode', PAINT_MODE_LIST, 'mc');
  if (!mode) return null;
  const info = PAINT_MODES[mode], kind = info.kind, formats = kind === 'picture' ? convFormatsOf(mode as never) : [], only = (ks: readonly string[], of: string): void => { for (const k of ks) if (a.has(k)) a.wrong(k)(`it is for ${of}, and not for ${mode}`); };
  if (kind === 'picture') only(['cols', 'rows'], 'characters and sprites');
  if (kind !== 'picture') only(['format'], 'bitmaps');
  if (kind !== 'chars') only(['charset'], 'characters');
  if (kind !== 'sprites') only(['hires', 'multicolor', 'wide', 'tall', 'whole'], 'sprites');
  const format = a.has('format') && formats.length ? a.one('format', formats as ConvFormat[]) : null, name = a.has('name') ? a.text('name', PAINT_NAME_MAX) : 'Untitled', charset = a.yes('charset'), wide = a.yes('wide'), tall = a.yes('tall'), whole = a.yes('whole');
  const hires = kind === 'sprites' ? a.whole('hires', 0, MAT_LINE, a.has('multicolor') ? 0 : 1) : 0, multi = kind === 'sprites' ? a.whole('multicolor', 0, MAT_LINE, a.has('hires') ? 0 : 1) : 0, layers = (hires ?? 0) + (multi ?? 0);
  if (kind === 'chars' ? charset : kind === 'sprites' && whole) for (const k of ['cols', 'rows']) if (a.has(k)) a.wrong(k)(charset ? 'a charset has as many characters as its mode: 256, or 64 in ECM' : 'sprites over the whole screen are as many as it takes');
  if (kind === 'sprites' && !layers) a.wrong('hires, multicolor')('one layer at least');
  if (kind === 'sprites' && layers > MAT_LINE) a.wrong('hires, multicolor')('the VIC shows eight sprites on a line: eight layers at most, of one sprite across');
  const most = kind === 'sprites' ? [matMaxCols(wide, Math.max(1, Math.min(MAT_LINE, layers))), matMaxRows(tall)] : [CHAR_COLS, CHAR_ROWS], cols = a.whole('cols', 1, most[0], kind === 'sprites' ? Math.min(3, most[0]) : most[0]), rows = a.whole('rows', 1, most[1], kind === 'sprites' ? 2 : most[1]);
  const bg = a.has('background') ? a.colour('background', false) : 0, border = a.has('border') ? a.colour('border', false) : 0, open = a.one('open_border', ['none', 'ends', 'all'] as const, 'none');
  let { palette, paletteName } = was;
  if (a.has('palette')) {
    const n = a.text('palette', 60), own = palettes.find(p => p.name.toLowerCase() === n?.toLowerCase()), built = PAINT_PALETTES.find(p => p.name.toLowerCase() === n?.toLowerCase() || p.id === n?.toLowerCase());
    if (own) { palette = paletteId(own); paletteName = own.name; } else if (built) { palette = built.id; paletteName = ''; } else if (n) a.wrong('palette')(`there is none called "${n}": ${[...PAINT_PALETTES, ...palettes].map(p => p.name).join(', ')}`);
  }
  if (bg && kind === 'picture' && CONV_FORMATS[format ?? formats[0]].black) a.wrong('background')(`${convFormatName(format ?? formats[0])} keeps none, and it is black then`);
  if (!name || (a.has('format') && formats.length && !format) || hires == null || multi == null || cols == null || rows == null || bg == null || border == null || !open) return null;
  const d = newPaint({ mode, name, format, cols, rows, sheet: charset, wide, tall, whole, hires, multi, bg, border, palette, paletteName }), full = !d.mat && paintField(d).border;
  if (a.has('border') && !paintField(d).border) a.wrong('border')('this picture has none around it');
  if (open !== 'none' && !full) a.wrong('open_border')(d.mat?.whole ? 'sprites over the whole screen open it by themselves' : 'this picture has no border');
  const size = d.mat ? `${d.mat.cols} × ${d.mat.rows} sprites in ${count(d.layers.length, 'layer')}` : d.sheet ? `a charset of ${(d.w / 8) * (d.h / 8)}` : kind === 'chars' ? `${d.w / 8} × ${d.h / 8} characters` : `${d.w} × ${d.h} pixels`;
  return { do: 'new', doc: full ? { ...d, ends: open !== 'none', side: open === 'all' } : d, text: `${info.label}${d.format ? ` (${CONV_FORMATS[d.format].label})` : ''}, ${size}` };
}

// ---- answers ------------------------------------------------------------------------------------------------------
export type McpPaintOutcome = 'done' | 'declined' | 'unanswered' | 'changed' | 'readonly';
/** a call that cannot be carried out as it stands: nothing was changed, and all that is wrong */
export const mcpPaintWrong = (problems: readonly string[]): McpAnswer => ({ text: [`Nothing was changed: ${count(problems.length, 'thing is', 'things are')} wrong in the call. Put ${problems.length === 1 ? 'it' : 'them'} right and send all of it again:`, ...problems.map(p => `- ${p}`)].join('\n'), isError: true });
export const mcpPaintNot = (outcome: Exclude<McpPaintOutcome, 'done'>): string => (outcome === 'declined' ? 'The user declined it in Mimir: nothing was changed. Do not ask again unless they tell you to.'
  : outcome === 'unanswered' ? 'The user did not answer in Mimir in time: nothing was changed. Ask them whether to try again.'
    : outcome === 'changed' ? 'The picture was changed in Paint while this was made ready: nothing of it was drawn. Look at it again with paint_look, then ask again.'
      : 'Mimir is set to let MCP clients read only (Settings → MCP → What clients may do): nothing was changed. The user can change the setting.');
/** the most frames an answer shows of a change in many */
const SHEET = 12;
/** What came of paint_draw and paint_edit: what was done, what is worth knowing, and the picture as it is now. `was`: the picture
 *  as it was before. */
export function mcpPaintAnswer(plan: McpPaintPlan, outcome: McpPaintOutcome, was?: PaintDoc): McpAnswer {
  const notes = plan.notes.length ? ['Worth knowing:', ...plan.notes.map(n => `- ${n}${n === PNT_KEPT ? '. paint_look shows where (and cell what one has), paint_edit\'s fix puts it right' : ''}`)] : [];
  if (!plan.lines.length) return { text: ['There was nothing to change: the picture is as asked already.', ...notes].join('\n') };
  const lines = plan.lines.map(l => `- ${l}`);
  if (outcome !== 'done') return { text: [mcpPaintNot(outcome), 'What was asked for:', ...lines].join('\n'), isError: true };
  const same = plan.doc === was, out = [same ? 'Done in Paint (the picture itself is as it was):' : 'Done in Paint, as one step the user can undo there (Ctrl+Z):', ...lines, ...notes, ...(plan.brushes.length ? [`Kept among the user's own brushes: ${plan.brushes.map(b => `"${b.name}"`).join(', ')}.`] : []), ...(plan.palettes.length ? [`Kept among the user's own palettes: ${plan.palettes.map(b => `"${b.name}"`).join(', ')}.`] : [])];
  let image: Uint8Array | undefined;
  if (plan.picture && plan.frames.length) {
    const all = plan.frames, some = all.length > SHEET ? [...new Set(Array.from({ length: SHEET }, (_, i) => all[Math.round((i * (all.length - 1)) / (SHEET - 1))]))] : all, look = mcpPaintLook({ doc: plan.doc, frame: plan.frame, layer: plan.layer, clip: plan.clip, sel: null }, { frames: some.length > 1 ? pntFrames(some).replace(/\s/g, '') : plan.frames[0] + 1 });
    image = look.image;
    if (image) out.push(`In the picture: ${look.text.split('\n')[0].replace(/^./, c => c.toLowerCase())}${some.length < all.length ? ` (${some.length} of the ${all.length} that were changed)` : ''}`);
  }
  if (!same) out.push('It is not saved in a file until the user or paint_file saves it.');
  return { text: out.join('\n'), ...(image ? { image } : {}) };
}

/** a call in a line, for the window's list of what clients ask for */
export function mcpPaintCallText(tool: string, input: unknown): string {
  const a = args(input), short = (v: unknown): string => String(v).slice(0, 32);
  if (tool === 'paint_draw' || tool === 'paint_edit') {
    if (a.undo === true) return `${tool}: undo`;
    const all = (Array.isArray(a.steps) ? a.steps : []).map(x => short(args(x).do ?? '?').slice(0, 16)), list: string[] = [];
    for (const k of all) { const last = list.at(-1), m = last && /^(.*?)(?: × (\d+))?$/.exec(last); if (m && m[1] === k) list[list.length - 1] = `${k} × ${Number(m[2] ?? 1) + 1}`; else list.push(k); }
    return `${tool}: ${list.slice(0, 6).join(', ') || 'nothing'}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  }
  const what = ['do', 'about', 'as', 'mode', 'from', 'name', 'address', 'file', 'clip'].filter(k => a[k] !== undefined && a[k] !== null).map(k => short(a[k])), more = ['frames', 'frame', 'layer', 'area', 'select', 'cell'].filter(k => a[k] !== undefined && a[k] !== null).map(k => `${k} ${short(a[k])}`), on = ['grid', 'pixels', 'data'].filter(k => a[k] === true);
  const all = [...what, ...more, ...on];
  return all.length ? `${tool}: ${all.join(', ')}` : tool;
}
/** the frames of a plan that are another than they were, in words, for the one who is asked */
export const mcpPaintWhere = (plan: McpPaintPlan): string => (plan.doc.frames.length < 2 ? '' : plan.frames.length === plan.doc.frames.length ? 'in every frame' : plan.frames.length ? `in ${pntFrameWord(plan.frames)}` : '');
