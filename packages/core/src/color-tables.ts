/* =====================================================================
 * Colour tables (spec 10.7, Färgtabeller): a table of C64 colours (0 to 15) for raster bars, a colour wash over a
 * text, colour RAM to cycle, a fade. Insert block → Table → Colours makes one: the colours chosen from the palette
 * or a ramp to start from, and an effect that animates them (cycle, ping-pong, fades, a flash, a pulse, grow,
 * sparkle, shine), written as a block that calls the script `colortable` (a script block: Edit… on it gives every
 * input, Run again makes it anew) or as the values themselves.
 *
 * Here: what the colours are (their names, how bright each is, the colour one step darker and one lighter), the
 * ramps to start from, the table and its frames as the script makes them (colorTableFrames: the dialog shows them
 * before the script runs, and the tests hold the script to them), the script's template in JavaScript and Python (the
 * same bytes from the same inputs) and the block's inputs and outputs (asmColorTableBlock).
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';
import { scriptBlockSpec, type BlockType, type ScriptBlockResult } from './script-block';
import { box, CHANCE, code, part, RUN, type Code } from './anim-kit';

/** the colours' names, as the C64's manual says them */
export const COLOR_NAMES: readonly string[] = ['black', 'white', 'red', 'cyan', 'purple', 'green', 'blue', 'yellow', 'orange', 'brown', 'light red', 'dark grey', 'grey', 'light green', 'light blue', 'light grey'];
/** how bright each colour is: 0 (black) to 8 (white), the nine levels the VIC-II's colours have */
export const COLOR_LUMA: readonly number[] = [0, 8, 2, 6, 3, 5, 1, 7, 3, 1, 5, 2, 4, 7, 4, 6];
/** each colour one step darker, keeping its hue where the palette has one (black stays black): yellow, light red,
 *  orange, red, brown, black; cyan, light blue, blue, black; white, light grey, grey, dark grey, black */
export const COLOR_DARKER: readonly number[] = [0, 15, 9, 14, 6, 12, 0, 10, 2, 0, 8, 0, 11, 5, 6, 12];
/** each colour one step lighter, the other way to white (white stays white) */
export const COLOR_LIGHTER: readonly number[] = [11, 1, 8, 1, 14, 13, 14, 1, 10, 2, 7, 12, 15, 1, 3, 1];

/** a table to start from: its name, what it is and its colours */
export interface ColorRamp { id: string; label: string; title: string; colors: readonly number[] }
export const COLOR_RAMPS: readonly ColorRamp[] = [
  { id: 'blue', label: 'Blue bar', title: 'A raster bar from blue to white and back', colors: [6, 14, 3, 1, 3, 14, 6] },
  { id: 'red', label: 'Red bar', title: 'A raster bar from brown through red and orange to white and back', colors: [9, 2, 8, 10, 7, 1, 7, 10, 8, 2, 9] },
  { id: 'green', label: 'Green bar', title: 'A raster bar from dark grey through green to white and back', colors: [11, 5, 13, 1, 13, 5, 11] },
  { id: 'grey', label: 'Grey bar', title: 'A raster bar of the greys, black to white and back', colors: [11, 12, 15, 1, 15, 12, 11] },
  { id: 'purple', label: 'Purple bar', title: 'A raster bar from blue through purple to white and back', colors: [6, 4, 10, 15, 1, 15, 10, 4, 6] },
  { id: 'fire', label: 'Fire', title: 'Black through brown, red, orange and yellow to white', colors: [0, 9, 2, 8, 10, 7, 1] },
  { id: 'ice', label: 'Ice', title: 'Black through blue and cyan to white', colors: [0, 6, 14, 3, 15, 1] },
  { id: 'gold', label: 'Gold', title: 'Brown, orange and yellow to white and back', colors: [9, 8, 10, 7, 1, 7, 10, 8] },
  { id: 'greys', label: 'Black to white', title: 'The greys from black to white', colors: [0, 11, 12, 15, 1] },
  { id: 'rainbow', label: 'Rainbow', title: 'Red, orange, yellow, green, cyan, blue, purple', colors: [2, 8, 7, 13, 5, 3, 14, 6, 4] },
  { id: 'luma', label: 'By brightness', title: 'All 16 colours from the darkest to the brightest', colors: [0, 6, 9, 11, 2, 4, 8, 12, 14, 5, 10, 3, 15, 7, 13, 1] },
];

/** what animates a table: nothing (one table), its colours moving round (cycle) or there and back (pingpong), a fade
 *  to black, from black or to white, a flash to white and back, a pulse to black and back, the colours coming one by
 *  one (grow), sparkles, a light running over them (shine) */
export type ColorEffect = 'none' | 'cycle' | 'pingpong' | 'fadeout' | 'fadein' | 'fadewhite' | 'flash' | 'pulse' | 'grow' | 'sparkle' | 'shine';
export const COLOR_EFFECTS: readonly ColorEffect[] = ['none', 'cycle', 'pingpong', 'fadeout', 'fadein', 'fadewhite', 'flash', 'pulse', 'grow', 'sparkle', 'shine'];
/** where in a byte each colour goes: as it is (0 to 15: $d020, colour RAM), in the high nibble (a bitmap's screen
 *  byte, pixel 1's colour), or in both */
export type ColorNibble = 'low' | 'high' | 'both';

/** a colour table: its colours and what is done to them, as the script `colortable` takes them */
export interface ColorTable {
  colors: readonly number[];
  effect: ColorEffect;
  /** how many frames (0: as many as the effect needs to come round) */
  frames: number;
  /** cycle, pingpong, shine: how many places the colours move a frame (below 0: the other way) */
  step: number;
  /** each colour so many times (a raster bar's lines) */
  stretch: number;
  mirror: boolean;
  reverse: boolean;
  /** the whole table so many times */
  repeat: number;
  /** the table made so long, repeated or cut (0: as long as it is) */
  length: number;
  /** grow: the colour where no colour is yet; sparkle: the colour that flashes, and its seed */
  back: number;
  spark: number;
  seed: number;
  nibble: ColorNibble;
}
/** the script's own values, as its declarations say them */
export const COLOR_TABLE_DEFAULTS: ColorTable = { colors: [6, 14, 3, 1, 3, 14, 6], effect: 'none', frames: 0, step: 1, stretch: 1, mirror: false, reverse: false, repeat: 1, length: 0, back: 0, spark: 1, seed: 1, nibble: 'low' };
/** the most colours a table has, and the most bytes its frames are together */
export const COLOR_TABLE_MAX = 1000;
export const COLOR_FRAMES_MAX_BYTES = 0x10000;
/** how wide shine's light is, in colours each side of its middle (the script's setting) */
const SHINE = 3;
/** sparkle: one value in so many sparkles a frame (the script's setting) */
const SPARKS = 8;
/** the other names the effects go by */
const EFFECT_ALIASES: Record<string, ColorEffect> = { rotate: 'cycle', roll: 'cycle', scroll: 'cycle', bounce: 'pingpong', fade: 'fadeout', fadeoff: 'fadeout', fadeon: 'fadein', white: 'fadewhite', glow: 'pulse', wipe: 'grow', twinkle: 'sparkle', glint: 'shine' };

const mod = (a: number, n: number) => ((a % n) + n) % n;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** how many steps of `next` a colour takes to `to` (black: darker, white: lighter) */
const stepsTo = (c: number, next: readonly number[], to: number) => { let k = 0; while (c !== to && k < 16) { c = next[c]; k++; } return k; };
const stepped = (c: number, next: readonly number[], k: number) => { for (let j = 0; j < k; j++) c = next[c]; return c; };
/** a level of `most` for frame f of `count` (the first 0, the last `most`) */
const level = (f: number, count: number, most: number) => (count > 1 ? Math.floor(f * most / (count - 1) + 0.5) : most);

/** The table a colour table's colours make (turned, mirrored, stretched, repeated, made so long), or why there is none. */
export function colorTableColors(ct: ColorTable): number[] | { problem: string } {
  let colors = [...ct.colors];
  if (!colors.length) return { problem: 'colors: one colour at least' };
  const bad = colors.find(c => !Number.isInteger(c) || c < 0 || c > 15);
  if (bad !== undefined) return { problem: `colors: ${bad} is no colour: 0 to 15` };
  if (!(ct.stretch >= 1)) return { problem: 'stretch: 1 at least' };
  if (!(ct.repeat >= 1)) return { problem: 'repeat: 1 at least' };
  if (ct.reverse) colors.reverse();
  if (ct.mirror) colors = colors.concat(colors.slice(0, -1).reverse());
  let table: number[] = [];
  for (const c of colors) for (let k = 0; k < ct.stretch; k++) table.push(c);
  const once = table;
  table = [];
  for (let k = 0; k < ct.repeat; k++) table.push(...once);
  if (ct.length) table = Array.from({ length: ct.length }, (_, i) => table[i % table.length]);
  if (table.length > COLOR_TABLE_MAX) return { problem: `the table has ${table.length} colours: ${COLOR_TABLE_MAX} at most` };
  return table;
}

/**
 * A colour table's frames as the script `colortable` makes them (the same numbers in JavaScript and Python): each a
 * table of colours 0 to 15 (the nibble not applied yet), the first the table itself; `auto` is how many frames the
 * effect needs to come round. Or why it cannot be: a colour that is none, an effect there is not, a cycle of step 0,
 * more bytes than a block holds.
 */
export function colorTableFrames(ct: ColorTable): { frames: number[][]; auto: number } | { problem: string } {
  const effect: string = EFFECT_ALIASES[String(ct.effect).trim().toLowerCase()] ?? String(ct.effect).trim().toLowerCase();
  if (!(COLOR_EFFECTS as readonly string[]).includes(effect)) return { problem: `there is no effect "${ct.effect}": ${COLOR_EFFECTS.join(', ')}` };
  for (const [k, v] of [['back', ct.back], ['spark', ct.spark]] as const) if (!Number.isInteger(v) || v < 0 || v > 15) return { problem: `${k}: ${v} is no colour: 0 to 15` };
  const table = colorTableColors(ct);
  if ('problem' in table) return table;
  const n = table.length, step = ct.step, w = SHINE;
  if ((effect === 'cycle' || effect === 'pingpong' || effect === 'shine') && !step) return { problem: `step: not 0 for ${effect} (how many places the colours move a frame)` };
  const dark = Math.max(...table.map(c => stepsTo(c, COLOR_DARKER, 0))), light = Math.max(...table.map(c => stepsTo(c, COLOR_LIGHTER, 1)));
  const swing = 2 * (n - 1), far = Math.abs(step);
  const auto = effect === 'none' ? 1
    : effect === 'cycle' ? n / gcd(n, far)
    : effect === 'pingpong' ? (n > 1 ? swing / gcd(swing, far) : 1)
    : effect === 'fadeout' || effect === 'fadein' ? dark + 1
    : effect === 'fadewhite' ? light + 1
    : effect === 'flash' ? Math.max(1, 2 * light)
    : effect === 'pulse' ? Math.max(1, 2 * dark)
    : effect === 'grow' ? n + 1
    : effect === 'sparkle' ? 16
    : Math.floor((n - 1 + 2 * w) / far) + 1;
  const count = effect === 'none' ? 1 : ct.frames || auto;
  if (!Number.isInteger(count) || count < 1) return { problem: `frames: ${ct.frames}: 1 at least (0: as many as the effect needs)` };
  if (count * n > COLOR_FRAMES_MAX_BYTES) return { problem: `${count} frames of ${n} colours are ${count * n} bytes: ${COLOR_FRAMES_MAX_BYTES} at most (fewer frames, or a shorter table)` };
  let chance = ct.seed % 65537 || 1;
  const random = () => (chance = (chance * 75) % 65537) / 65537;
  const frame = (f: number): number[] => {
    switch (effect) {
      case 'cycle': return table.map((_, i) => table[mod(i - f * step, n)]);
      case 'pingpong': {
        if (n < 2) return [...table];
        const ph = mod(f * step, swing), off = ph <= n - 1 ? ph : swing - ph;
        return table.map((_, i) => table[mod(i - off, n)]);
      }
      case 'fadeout': return table.map(c => stepped(c, COLOR_DARKER, level(f, count, dark)));
      case 'fadein': return table.map(c => stepped(c, COLOR_DARKER, level(count - 1 - f, count, dark)));
      case 'fadewhite': return table.map(c => stepped(c, COLOR_LIGHTER, level(f, count, light)));
      case 'flash': { const k = Math.floor(light * (1 - Math.abs(2 * f / count - 1)) + 0.5); return table.map(c => stepped(c, COLOR_LIGHTER, k)); }
      case 'pulse': { const k = Math.floor(dark * (1 - Math.abs(2 * f / count - 1)) + 0.5); return table.map(c => stepped(c, COLOR_DARKER, k)); }
      case 'grow': { const k = count > 1 ? Math.floor(f * n / (count - 1) + 0.5) : n; return table.map((c, i) => (i < k ? c : ct.back)); }
      case 'sparkle': return table.map(c => (random() < 1 / SPARKS ? ct.spark : c));
      case 'shine': {
        const at = step > 0 ? -w + f * step : n - 1 + w + f * step;
        return table.map((c, i) => stepped(c, COLOR_LIGHTER, Math.max(0, w - Math.abs(i - at))));
      }
      default: return [...table];
    }
  };
  return { frames: Array.from({ length: count }, (_, f) => frame(f)), auto };
}

/** a colour as the nibble puts it in a byte */
export const colorByte = (c: number, nibble: ColorNibble) => (nibble === 'high' ? c << 4 : nibble === 'both' ? (c << 4) | c : c);

/* ---- the script colortable ---- */

/** the name of the script a colour table's block calls: the template `colortable`, a copy of it in the project */
export const COLORTABLE_SCRIPT = 'colortable';

const DECL = [
  '// @about A table of C64 colours for raster bars, a colour wash or colour RAM: turned, mirrored, stretched, repeated, and animated (cycle, ping-pong, fades, a flash, a pulse, grow, sparkle, shine) as frames',
  '// @in  colors:  byte[] = [6, 14, 3, 1, 3, 14, 6] // the colours, 0 to 15: black, white, red, cyan, purple, green, blue, yellow, orange, brown, light red, dark grey, grey, light green, light blue, light grey',
  '// @in  effect:  text of none|cycle|pingpong|fadeout|fadein|fadewhite|flash|pulse|grow|sparkle|shine = "none"   // none, cycle, pingpong, fadeout, fadein, fadewhite, flash, pulse, grow, sparkle, shine',
  '// @in  frames:  word = 0        // how many frames (0: as many as the effect needs to come round)',
  '// @in  step:    sbyte = 1       // cycle, pingpong, shine: how many places the colours move a frame (below 0: the other way)',
  '// @in  stretch: byte = 1        // each colour so many times: a raster bar\'s lines',
  '// @in  mirror:  bool = false    // there and back: the colours, then the same back without the last (a bar)',
  '// @in  reverse: bool = false    // back to front',
  '// @in  repeat:  byte = 1        // the whole table so many times',
  '// @in  length:  word = 0        // the table made so long, repeated or cut (0: as long as it is)',
  '// @in  back:    byte = 0        // grow: the colour where no colour is yet',
  '// @in  spark:   byte = 1        // sparkle: the colour that flashes',
  '// @in  seed:    word = 1        // sparkle: where its chance starts (the same seed, the same sparkles)',
  '// @in  nibble:  text of low|high|both = "low"    // low: the colour as it is ($d020, colour RAM); high: in the high nibble (a bitmap\'s screen byte); both',
  '// @out colors:  byte[] colours size a line // the table: the first frame (colours: the editor draws them as colours)',
  '// @out frames:  byte[] colours size a line // every frame, one after the other, a frame a line',
  '// @out size:    number                     // how many colours a frame has',
  '// @out count:   number                     // how many frames',
];

const TEXT = [
  'A script block of an Assembler project calls this script and writes the',
  'table it makes into the source. Insert block → Table → Colours puts in',
  'such a block, with the colours picked from the palette and an effect',
  'played as it is chosen; Edit… on the block gives every input.',
  '',
  'The table: the colours, back to front (reverse), there and back (mirror),',
  'each so many times (stretch), the whole so many times (repeat), made so',
  'long (length). The effect makes frames of it: cycle moves the colours',
  'round, pingpong there and back, fadeout to black, fadein from black,',
  'fadewhite to white, flash to white and back, pulse to black and back, grow',
  'puts them in one by one, sparkle flashes spark here and there, shine runs',
  'a light over them. A fade goes a colour at a time down the darker table',
  'below (or up the lighter one): change a colour\'s step there to fade it',
  'another way.',
  '',
  'The outputs: colors is the table, frames all the frames one after the',
  'other (a frame a line), size how many colours a frame has and count how',
  'many frames. A raster bar, a frame each 50th of a second:',
  '',
  '    ldx #0',
  '    lda bar,x  ;  sta $d021  ;  (wait for the next line)  ;  inx',
  '    cpx #bar_size  ;  bne …',
  '',
  'and the frame to show, frame * size into a pointer to bar\'s frames.',
];

const PARTS: Record<Code, { settings: string[]; kit: string[]; body: string[] }> = {
  js: {
    settings: code(`
const SHINE = 3;          // shine: how wide its light is, in colours each side of its middle
const SPARKS = 8;         // sparkle: one colour in so many sparkles a frame`),
    kit: code(`
// each colour one step darker (black stays black) and one step lighter (white stays white): a fade goes down or up
//            black white red cyan purple green blue yellow orange brown lred dgrey grey lgreen lblue lgrey
const DARKER  = [0,   15,   9,  14,  6,     12,   0,   10,    2,     0,    8,   0,    11,  5,     6,    12];
const LIGHTER = [11,  1,    8,  1,   14,    13,   14,  1,     10,    2,    7,   12,   15,  1,     3,    1];
const EFFECTS = ["none", "cycle", "pingpong", "fadeout", "fadein", "fadewhite", "flash", "pulse", "grow", "sparkle", "shine"];
// the other names they go by
const ALIASES = { rotate: "cycle", roll: "cycle", scroll: "cycle", bounce: "pingpong", fade: "fadeout", fadeoff: "fadeout", fadeon: "fadein", white: "fadewhite", glow: "pulse", wipe: "grow", twinkle: "sparkle", glint: "shine" };
const mod = (a, n) => ((a % n) + n) % n;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
// how many steps a colour takes to black (darker) or white (lighter), and a colour so many steps on
const stepsTo = (c, next, to) => { let k = 0; while (c !== to && k < 16) { c = next[c]; k++; } return k; };
const stepped = (c, next, k) => { for (let j = 0; j < k; j++) c = next[c]; return c; };
// a level of most for frame f of count (the first 0, the last most)
const level = (f, count, most) => (count > 1 ? Math.floor(f * most / (count - 1) + 0.5) : most);`),
    body: code(`
const input = { ...block.inputs };
const lower = s => String(s).trim().toLowerCase();
const effect = ALIASES[lower(input.effect)] ?? lower(input.effect), nibble = lower(input.nibble);
if (!EFFECTS.includes(effect)) throw new Error(\`there is no effect "\${input.effect}": \${EFFECTS.join(", ")}\`);
if (!["low", "high", "both"].includes(nibble)) throw new Error(\`nibble "\${input.nibble}": low, high or both\`);
let colors = [...input.colors];
if (!colors.length) throw new Error("colors: one colour at least");
const bad = colors.find(c => c > 15);
if (bad !== undefined) throw new Error(\`colors: \${bad} is no colour: 0 to 15\`);
for (const k of ["back", "spark"]) if (input[k] > 15) throw new Error(\`\${k}: \${input[k]} is no colour: 0 to 15\`);
if (input.stretch < 1) throw new Error("stretch: 1 at least");
if (input.repeat < 1) throw new Error("repeat: 1 at least");

// the table: turned, mirrored, stretched, repeated, made so long
if (input.reverse) colors.reverse();
if (input.mirror) colors = colors.concat(colors.slice(0, -1).reverse());
let table = [];
for (const c of colors) for (let k = 0; k < input.stretch; k++) table.push(c);
table = Array.from({ length: input.repeat }, () => table).flat();
if (input.length) table = Array.from({ length: input.length }, (_, i) => table[i % table.length]);
const n = table.length, step = input.step, w = SHINE;
if (n > 1000) throw new Error(\`the table has \${n} colours: 1000 at most\`);
if (["cycle", "pingpong", "shine"].includes(effect) && !step) throw new Error(\`step: not 0 for \${effect} (how many places the colours move a frame)\`);

// how many frames: as many as the effect needs to come round, or as many as asked for
const dark = Math.max(...table.map(c => stepsTo(c, DARKER, 0))), light = Math.max(...table.map(c => stepsTo(c, LIGHTER, 1)));
const swing = 2 * (n - 1), far = Math.abs(step);
const AUTO = {
  none: 1, cycle: n / gcd(n, far), pingpong: n > 1 ? swing / gcd(swing, far) : 1, fadeout: dark + 1, fadein: dark + 1, fadewhite: light + 1,
  flash: Math.max(1, 2 * light), pulse: Math.max(1, 2 * dark), grow: n + 1, sparkle: 16, shine: Math.floor((n - 1 + 2 * w) / far) + 1,
};
const count = effect === "none" ? 1 : input.frames || AUTO[effect];
if (count * n > 65536) throw new Error(\`\${count} frames of \${n} colours are \${count * n} bytes: 65536 at most (fewer frames, or a shorter table)\`);
const { seed } = input;
`).concat(CHANCE.js, code(`

// a frame: the table as the effect has it at frame f
function frame(f) {
  switch (effect) {
    case "cycle": return table.map((_, i) => table[mod(i - f * step, n)]);
    case "pingpong": {
      if (n < 2) return [...table];
      const ph = mod(f * step, swing), off = ph <= n - 1 ? ph : swing - ph;
      return table.map((_, i) => table[mod(i - off, n)]);
    }
    case "fadeout": return table.map(c => stepped(c, DARKER, level(f, count, dark)));
    case "fadein": return table.map(c => stepped(c, DARKER, level(count - 1 - f, count, dark)));
    case "fadewhite": return table.map(c => stepped(c, LIGHTER, level(f, count, light)));
    case "flash": { const k = Math.floor(light * (1 - Math.abs(2 * f / count - 1)) + 0.5); return table.map(c => stepped(c, LIGHTER, k)); }
    case "pulse": { const k = Math.floor(dark * (1 - Math.abs(2 * f / count - 1)) + 0.5); return table.map(c => stepped(c, DARKER, k)); }
    case "grow": { const k = count > 1 ? Math.floor(f * n / (count - 1) + 0.5) : n; return table.map((c, i) => (i < k ? c : input.back)); }
    case "sparkle": return table.map(c => (random() < 1 / SPARKS ? input.spark : c));
    case "shine": {
      const at = step > 0 ? -w + f * step : n - 1 + w + f * step;
      return table.map((c, i) => stepped(c, LIGHTER, Math.max(0, w - Math.abs(i - at))));
    }
    default: return [...table];
  }
}
const frames = [];
for (let f = 0; f < count; f++) frames.push(frame(f));

// the outputs: the block writes those it gives a label (size is how many a line of frames has, so it is always given)
const put = c => (nibble === "high" ? c << 4 : nibble === "both" ? (c << 4) | c : c);
if (block.writes("colors")) block.output("colors", frames[0].map(put));
if (block.writes("frames")) block.output("frames", frames.flat().map(put));
block.output("size", n);
if (block.writes("count")) block.output("count", count);
print(\`\${n} colours, \${count} frame\${count === 1 ? "" : "s"} of \${effect}\` + (block.run ? "" : ": a script block writes them into the source"));`)),
  },
  py: {
    settings: code(`
SHINE = 3                 # shine: how wide its light is, in colours each side of its middle
SPARKS = 8                # sparkle: one colour in so many sparkles a frame`),
    kit: code(`
import math

# each colour one step darker (black stays black) and one step lighter (white stays white): a fade goes down or up
#          black white red cyan purple green blue yellow orange brown lred dgrey grey lgreen lblue lgrey
DARKER  = [0,   15,   9,  14,  6,     12,   0,   10,    2,     0,    8,   0,    11,  5,     6,    12]
LIGHTER = [11,  1,    8,  1,   14,    13,   14,  1,     10,    2,    7,   12,   15,  1,     3,    1]
EFFECTS = ["none", "cycle", "pingpong", "fadeout", "fadein", "fadewhite", "flash", "pulse", "grow", "sparkle", "shine"]
# the other names they go by
ALIASES = {"rotate": "cycle", "roll": "cycle", "scroll": "cycle", "bounce": "pingpong", "fade": "fadeout", "fadeoff": "fadeout", "fadeon": "fadein", "white": "fadewhite", "glow": "pulse", "wipe": "grow", "twinkle": "sparkle", "glint": "shine"}

# how many steps a colour takes to black (darker) or white (lighter), and a colour so many steps on
def steps_to(c, nxt, to):
    k = 0
    while c != to and k < 16:
        c = nxt[c]
        k += 1
    return k

def stepped(c, nxt, k):
    for _ in range(k):
        c = nxt[c]
    return c

# a level of most for frame f of count (the first 0, the last most)
def level(f, count, most):
    return math.floor(f * most / (count - 1) + 0.5) if count > 1 else most`),
    body: code(`
inputs = block.inputs
def lower(s):
    return str(s).strip().lower()
effect = ALIASES.get(lower(inputs.effect), lower(inputs.effect))
nibble = lower(inputs.nibble)
if effect not in EFFECTS:
    raise ValueError(f'there is no effect "{inputs.effect}": {", ".join(EFFECTS)}')
if nibble not in ("low", "high", "both"):
    raise ValueError(f'nibble "{inputs.nibble}": low, high or both')
colors = list(inputs.colors)
if not colors:
    raise ValueError("colors: one colour at least")
for c in colors:
    if c > 15:
        raise ValueError(f"colors: {c} is no colour: 0 to 15")
for k in ("back", "spark"):
    if inputs[k] > 15:
        raise ValueError(f"{k}: {inputs[k]} is no colour: 0 to 15")
if inputs.stretch < 1:
    raise ValueError("stretch: 1 at least")
if inputs.repeat < 1:
    raise ValueError("repeat: 1 at least")

# the table: turned, mirrored, stretched, repeated, made so long
if inputs.reverse:
    colors.reverse()
if inputs.mirror:
    colors = colors + colors[:-1][::-1]
table = [c for c in colors for _ in range(inputs.stretch)] * inputs.repeat
if inputs.length:
    table = [table[i % len(table)] for i in range(inputs.length)]
n, step, w = len(table), inputs.step, SHINE
if n > 1000:
    raise ValueError(f"the table has {n} colours: 1000 at most")
if effect in ("cycle", "pingpong", "shine") and not step:
    raise ValueError(f"step: not 0 for {effect} (how many places the colours move a frame)")

# how many frames: as many as the effect needs to come round, or as many as asked for
dark = max(steps_to(c, DARKER, 0) for c in table)
light = max(steps_to(c, LIGHTER, 1) for c in table)
swing, far = 2 * (n - 1), abs(step)
AUTO = {
    "none": 1, "cycle": n // math.gcd(n, far), "pingpong": swing // math.gcd(swing, far) if n > 1 else 1, "fadeout": dark + 1, "fadein": dark + 1, "fadewhite": light + 1,
    "flash": max(1, 2 * light), "pulse": max(1, 2 * dark), "grow": n + 1, "sparkle": 16, "shine": (n - 1 + 2 * w) // far + 1 if far else 1,
}
count = 1 if effect == "none" else inputs.frames or AUTO[effect]
if count * n > 65536:
    raise ValueError(f"{count} frames of {n} colours are {count * n} bytes: 65536 at most (fewer frames, or a shorter table)")
seed = inputs.seed
`).concat(CHANCE.py, code(`

# a frame: the table as the effect has it at frame f
def frame(f):
    if effect == "cycle":
        return [table[(i - f * step) % n] for i in range(n)]
    if effect == "pingpong":
        if n < 2:
            return list(table)
        ph = (f * step) % swing
        off = ph if ph <= n - 1 else swing - ph
        return [table[(i - off) % n] for i in range(n)]
    if effect == "fadeout":
        return [stepped(c, DARKER, level(f, count, dark)) for c in table]
    if effect == "fadein":
        return [stepped(c, DARKER, level(count - 1 - f, count, dark)) for c in table]
    if effect == "fadewhite":
        return [stepped(c, LIGHTER, level(f, count, light)) for c in table]
    if effect == "flash":
        k = math.floor(light * (1 - abs(2 * f / count - 1)) + 0.5)
        return [stepped(c, LIGHTER, k) for c in table]
    if effect == "pulse":
        k = math.floor(dark * (1 - abs(2 * f / count - 1)) + 0.5)
        return [stepped(c, DARKER, k) for c in table]
    if effect == "grow":
        k = math.floor(f * n / (count - 1) + 0.5) if count > 1 else n
        return [c if i < k else inputs.back for i, c in enumerate(table)]
    if effect == "sparkle":
        return [inputs.spark if random() < 1 / SPARKS else c for c in table]
    if effect == "shine":
        at = -w + f * step if step > 0 else n - 1 + w + f * step
        return [stepped(c, LIGHTER, max(0, w - abs(i - at))) for i, c in enumerate(table)]
    return list(table)

frames = [frame(f) for f in range(count)]

# the outputs: the block writes those it gives a label (size is how many a line of frames has, so it is always given)
def put(c):
    return c << 4 if nibble == "high" else (c << 4) | c if nibble == "both" else c
if block.writes("colors"):
    block.output("colors", [put(c) for c in frames[0]])
if block.writes("frames"):
    block.output("frames", [put(c) for fr in frames for c in fr])
block.output("size", n)
if block.writes("count"):
    block.output("count", count)
print(f"{n} colours, {count} frame{'' if count == 1 else 's'} of {effect}" + ("" if block.run else ": a script block writes them into the source"))`)),
  },
};

function template(lang: Code): ScriptTemplate {
  const c = lang === 'py' ? '#' : '//';
  const p = PARTS[lang];
  const lines = [
    ...box(c, 'Colour tables, for a script block', [...TEXT, '', RUN]),
    '',
    ...(lang === 'py' ? DECL.map(l => l.replace(/\/\//g, '#')) : DECL),
    '',
    part(c, 'settings: change these'),
    ...p.settings,
    '',
    part(c, 'the colours: darker and lighter'),
    ...p.kit,
    '',
    part(c, 'the table and its frames'),
    ...p.body,
  ];
  return {
    name: COLORTABLE_SCRIPT, title: 'Colour tables, for a script block',
    about: 'A script for a script block of the Assembler: a table of C64 colours (raster bars, a colour wash, colour RAM) turned, mirrored, stretched, repeated and animated as frames: cycle, ping-pong, fades, a flash, a pulse, grow, sparkle, shine. Insert block → Table → Colours puts in a block that calls it.',
    pads: [], source: `${lines.join('\n')}\n`, code: lang,
  };
}
export const COLORTABLE_JS: ScriptTemplate = template('js');
export const COLORTABLE_PY: ScriptTemplate = template('py');

/** A script is one a colour table's block can call: it takes the colours and an effect, and gives the table, its frames
 *  and how many colours a frame has (the template, or a copy of it changed). */
export function colortableFits(script: { source: string; code?: string | null }): boolean {
  const spec = scriptBlockSpec(script.source, (script.code ?? 'js') as never);
  if (spec.problems.length) return false;
  const inp = (n: string, k: BlockType['kind']) => spec.inputs.some(p => p.name === n && p.type.kind === k);
  const bytes = (t: BlockType) => t.kind === 'list' && t.of.kind === 'num' && t.of.of === 'byte' && !t.lohi;
  const out = (n: string, test: (t: BlockType) => boolean) => spec.outputs.some(p => p.name === n && test(p.type));
  return inp('colors', 'list') && inp('effect', 'text') && out('colors', bytes) && out('frames', bytes) && out('size', t => t.kind === 'num') && out('count', t => t.kind === 'num');
}

/** how a table is given to the block: its inputs, those of them that are the script's own value left out */
function colorIns(ct: ColorTable): Record<string, string> {
  const d = COLOR_TABLE_DEFAULTS, ins: Record<string, string> = { colors: `[${ct.colors.join(', ')}]`, effect: JSON.stringify(ct.effect) };
  const num = (k: 'frames' | 'step' | 'stretch' | 'repeat' | 'length' | 'back' | 'spark' | 'seed') => { if (ct[k] !== d[k]) ins[k] = String(ct[k]); };
  const flag = (k: 'mirror' | 'reverse') => { if (ct[k] !== d[k]) ins[k] = String(ct[k]); };
  if (ct.effect !== 'none') num('frames');
  if (ct.effect === 'cycle' || ct.effect === 'pingpong' || ct.effect === 'shine') num('step');
  num('stretch'); flag('mirror'); flag('reverse'); num('repeat'); num('length');
  if (ct.effect === 'grow') num('back');
  if (ct.effect === 'sparkle') { num('spark'); num('seed'); }
  if (ct.nibble !== d.nibble) ins.nibble = JSON.stringify(ct.nibble);
  return ins;
}

/** the labels a colour table's block gives its outputs: the table (no effect) or its frames under `label`, how many
 *  colours a frame has as `label_size`, how many frames as `label_count` (an effect) */
export function colorTableLabels(effect: ColorEffect, label: string): Record<string, string> {
  return effect === 'none' ? { colors: label, size: `${label}_size` } : { frames: label, size: `${label}_size`, count: `${label}_count` };
}

/**
 * A colour table's block: the colortable script's inputs as the block writes them, its outputs' labels, and what the
 * script gives for them (the frames as colorTableFrames makes them, which the script makes too): the block's lines can
 * be shown before the script runs. A table that cannot be: `problem`.
 */
export function asmColorTableBlock(ct: ColorTable, label: string): { ins: Record<string, string>; outs: Record<string, string>; frames: number[][]; gives: ScriptBlockResult } | { problem: string } {
  const r = colorTableFrames(ct);
  if ('problem' in r) return r;
  const put = (c: number) => colorByte(c, ct.nibble), outs = colorTableLabels(ct.effect, label);
  const all: Record<string, unknown> = { colors: r.frames[0].map(put), frames: r.frames.flat().map(put), size: r.frames[0].length, count: r.frames.length };
  return {
    ins: colorIns(ct), outs, frames: r.frames,
    // (the outputs the block writes, and how many colours a frame has, which the script always gives)
    gives: { outputs: Object.fromEntries(Object.entries(all).filter(([k]) => k in outs || k === 'size')) },
  };
}
