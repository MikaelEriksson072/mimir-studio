/* =====================================================================
 * What the animation templates share (spec 10.7: Sprite-animationer, Tecken- och bitmapanimationer): the box their
 * comment is in, the lines that head their parts, code written as one text, and chance from a seed that is the same
 * in JavaScript and in Python (Lehmer's, as the ZX81 had it), so that a seed makes the same graphics in both.
 * sprite-anims.ts, char-anims.ts and bitmap-anims.ts make the templates with them.
 * ===================================================================== */
import type { ScriptTemplate } from './script-templates';

export type Code = 'js' | 'py';
const W = 76;
/** a template's comment: its title in a box, and what it says */
export const box = (c: string, title: string, text: readonly string[]): string[] => [
  `${c} ${'='.repeat(W)}`,
  `${c}  ${title}${' '.repeat(Math.max(1, W - 2 - title.length - 'Mimir template'.length))}Mimir template`,
  `${c} ${'-'.repeat(W)}`,
  ...text.map(l => (l ? `${c}  ${l}` : c)),
  `${c} ${'='.repeat(W)}`,
];
/** the line that heads a part of a template */
export const part = (c: string, title: string) => `${c} ---- ${title} ${'-'.repeat(Math.max(4, W - 6 - title.length))}`;
/** lines of code written as one text: its first and last line ends left out */
export const code = (text: string): string[] => text.replace(/^\n/, '').replace(/\n$/, '').split('\n');
/** what every animation's comment says last */
export const RUN = 'Run here in the Scripts tab it takes the values written after each @in.';

/** chance from a seed (the input seed), the same in JavaScript and in Python */
export const CHANCE: Record<Code, string[]> = {
  js: code(`
// chance from the seed: the same in JavaScript and in Python (Lehmer's, as the ZX81 had it)
let chance = seed % 65537 || 1;
const random = () => (chance = (chance * 75) % 65537) / 65537;`),
  py: code(`
# chance from the seed: the same in JavaScript and in Python (Lehmer's, as the ZX81 had it)
chance = [seed % 65537 or 1]

def random():
    chance[0] = chance[0] * 75 % 65537
    return chance[0] / 65537`),
};

/** the input op of the ones that mask graphics with other graphics (anim_mask, chars_mask, bitmap_mask), and how(a, b),
 *  a byte of the source put together with the mask's byte as op says */
export const MASK_OP_IN = '// @in  op:         text of and|or|xor = "and"  // how the mask is used: and (only what it covers stays), or (it is added) or xor (what it covers is turned the other way round)';
export const MASK_OP: Record<Code, string> = {
  js: code(`
const how = { and: (a, b) => a & b, or: (a, b) => a | b, xor: (a, b) => a ^ b }[op];
if (!how) throw new Error('op: "and", "or" or "xor", not "' + op + '"');`).join('\n'),
  py: code(`
if op not in ("and", "or", "xor"):
    raise ValueError(f'op: "and", "or" or "xor", not "{op}"')

def how(a, b):
    return a & b if op == "and" else a | b if op == "or" else a ^ b`).join('\n'),
};

/** an animation template's parts: the box's title and text, its @about/@in/@out lines (written with //: Python's
 *  get #), its settings, the kit it draws with (under its part's title) and the frames it makes */
export interface AnimParts {
  name: string; title: string; about: string; boxTitle: string;
  text: string[];
  decl: string[];
  settings: Record<Code, string[]>;
  kitTitle: string;
  kit: Record<Code, string[]>;
  body: Record<Code, string[]>;
}

/** an animation's template in one of the languages */
export function animTemplate(a: AnimParts, lang: Code): ScriptTemplate {
  const c = lang === 'py' ? '#' : '//';
  const decl = (lines: readonly string[]) => (lang === 'py' ? lines.map(l => l.replace(/\/\//g, '#')) : [...lines]);
  const lines = [
    ...box(c, a.boxTitle, [...a.text, '', RUN]),
    '',
    ...decl(a.decl),
    '',
    part(c, 'settings: change these'),
    ...a.settings[lang],
    '',
    part(c, a.kitTitle),
    ...a.kit[lang],
    '',
    part(c, 'the frames'),
    ...a.body[lang],
  ];
  return { name: a.name, title: a.title, about: a.about, pads: [], source: `${lines.join('\n')}\n`, code: lang };
}
