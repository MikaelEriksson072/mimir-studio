/* =====================================================================
 * What a script is for, read from the script itself (spec 10.7, Skriptväljaren): the list a script is chosen from
 * (the Assembler's script blocks, the Inspector's Script) is divided into sprites, chars, bitmaps, screens and the
 * rest, and no one has said which of them a script of the user's own is. So it is worked out, each time the script is
 * read (it is right again as soon as the script changes):
 *
 *   1. a line of the script says it:  // @category sprite     (sprite, char, bitmap, screen or other)
 *   2. it gives graphics: its first output that is a sprite, a char, a bitmap or a screen (or a series of them)
 *   3. it takes graphics in and gives something else (a table of a sprite's widths): the graphics it takes
 *   4. its name speaks of them (sprite_path, a table for sprites; font_widths; screen_colours)
 *   5. else: the rest
 *
 * and, within its category, what it does, which is how it is sorted there: it draws graphics of its own, it changes
 * the ones it is given, it reads them; or, among the rest, it gives a table, colours, records, a text, code, numbers.
 * The templates are read the same way, so they need no category written into them.
 * ===================================================================== */
import type { ScriptCode } from './types';
import { BLOCK_GFX, scriptBlockSpec, type BlockGfx, type BlockPort, type ScriptBlockSpec } from './script-block';

/** what a script is sorted under: the graphics it is for, or the rest */
export type ScriptCategory = BlockGfx | 'other';
/** the categories in the order they are shown */
export const SCRIPT_CATEGORIES: readonly ScriptCategory[] = ['sprite', 'char', 'bitmap', 'screen', 'other'];
export const SCRIPT_CATEGORY_LABEL: Readonly<Record<ScriptCategory, string>> = { sprite: 'Sprites', char: 'Chars', bitmap: 'Bitmaps', screen: 'Screens', other: 'Other' };

/** what a script does in its category, in the order they are sorted: graphics drawn, changed, read; and for the rest
 *  what it gives (`tool`: it declares no output, so it gives a block nothing) */
export type ScriptDoes = 'draws' | 'changes' | 'reads' | 'table' | 'colours' | 'records' | 'text' | 'code' | 'numbers' | 'tool';
const DOES_ORDER: readonly ScriptDoes[] = ['draws', 'changes', 'reads', 'table', 'colours', 'records', 'text', 'code', 'numbers', 'tool'];

/** a script as it is sorted: its category, what it does there (`tag`: that in a word or two, as a list says it), why
 *  it is sorted so (said to the one who wonders), whether the script says its category itself (`given`), and what is
 *  wrong with what it says */
export interface ScriptSort { category: ScriptCategory; does: ScriptDoes; tag: string; why: string; given: boolean; problem?: string }

/** the script's own word for its category, as the line `@category …` may write it */
const WORDS: Readonly<Record<string, ScriptCategory>> = {
  sprite: 'sprite', sprites: 'sprite', char: 'char', chars: 'char', charset: 'char', charsets: 'char', font: 'char', fonts: 'char',
  bitmap: 'bitmap', bitmaps: 'bitmap', screen: 'screen', screens: 'screen', other: 'other', others: 'other', rest: 'other',
};
const CATEGORY_LINE = /^\s*(?:\/\/|#|;)\s*@category\b[ \t]*(.*)$/;
/** what a name speaks of, word by word (sprite_path, FontWidths, screen2colours) */
const NAME_WORDS: readonly [RegExp, ScriptCategory][] = [
  [/^sprites?$|^spr$/, 'sprite'], [/^chars?$|^charsets?$|^fonts?$|^chr$/, 'char'], [/^bitmaps?$|^koala$|^bmp$/, 'bitmap'], [/^screens?$|^petscii$|^scr$/, 'screen'],
];

const gfxOf = (p: BlockPort): BlockGfx | null => (p.type.kind === 'gfx' ? p.type.of : p.type.kind === 'list' && p.type.of.kind === 'gfx' ? p.type.of.of : null);
/** what a script that gives no graphics gives: its first output that is more than a number, else numbers */
function givesOf(spec: ScriptBlockSpec): { does: ScriptDoes; port: BlockPort | null } {
  const outs = spec.outputs.filter(p => gfxOf(p) == null);
  if (!outs.length) return { does: 'tool', port: null };
  const p = outs.find(x => x.type.kind !== 'num') ?? outs[0], t = p.type;
  if (t.kind === 'code') return { does: 'code', port: p };
  if (t.kind === 'text') return { does: 'text', port: p };
  if (t.kind === 'record') return { does: 'records', port: p };
  if (t.kind === 'list') return { does: t.colours ? 'colours' : t.of.kind === 'record' ? 'records' : t.of.kind === 'text' ? 'text' : 'table', port: p };
  return { does: 'numbers', port: p };
}
const TAG: Readonly<Record<Exclude<ScriptDoes, 'draws' | 'changes' | 'reads'>, string>> = { table: 'table', colours: 'colours', records: 'records', text: 'text', code: 'code', numbers: 'numbers', tool: 'no output' };
/** the words of a name: split where it is split (_ - . space), where a capital starts a word and where digits do */
const nameWords = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);

/**
 * A script sorted: its category and what it does in it, read from what it declares (`@in`, `@out`), from its own line
 * `@category`, and last from its name. `spec`: what it declares, when that is read already.
 */
export function scriptCategory(s: { name?: string; source: string; code?: ScriptCode | null }, spec: ScriptBlockSpec = scriptBlockSpec(s.source, s.code)): ScriptSort {
  let said: ScriptCategory | null = null, problem: string | undefined;
  for (const raw of s.source.split('\n')) {
    const m = CATEGORY_LINE.exec(raw.replace(/\r$/, ''));
    if (!m) continue;
    // (written with or without a colon: @category sprite, @category: sprite)
    const text = m[1].replace(/^[\s:=]+/, '').trim(), w = text.split(/[\s,;:.]+/)[0]?.toLowerCase() ?? '';
    if (Object.prototype.hasOwnProperty.call(WORDS, w)) { said = WORDS[w]; problem = undefined; break; }
    problem = `@category ${text || '(nothing)'}: a category is sprite, char, bitmap, screen or other`;
  }
  const out = spec.outputs.find(p => gfxOf(p) != null) ?? null, inp = spec.inputs.find(p => gfxOf(p) != null) ?? null;
  const named = (() => { for (const w of nameWords(s.name ?? '')) for (const [re, c] of NAME_WORDS) if (re.test(w)) return { c, w }; return null; })();
  let category: ScriptCategory, why: string;
  if (said) { category = said; why = `its line @category ${said} says so`; }
  else if (out) { category = gfxOf(out)!; why = `its output ${out.name} is ${out.typeText}`; }
  else if (inp) { category = gfxOf(inp)!; why = `its input ${inp.name} takes ${inp.typeText}`; }
  else if (named) { category = named.c; why = `its name speaks of ${named.w}`; }
  else { category = 'other'; why = spec.outputs.length ? 'it gives no graphics and takes none' : 'it declares no output'; }
  // what it does there: graphics of the category it gives (drawn, or the ones it is given changed) or only takes
  // (a script its own line puts elsewhere than its graphics, with nothing but graphics to give: those it gives)
  let does: ScriptDoes, tag: string;
  const rest = givesOf(spec);
  const made = (category !== 'other' ? spec.outputs.find(p => gfxOf(p) === category) : null) ?? (rest.port ? null : out);
  const takes = category === 'other' ? null : spec.inputs.find(p => gfxOf(p) === category) ?? null;
  if (made) {
    const g = gfxOf(made)!;
    // (an input named before is only what a script before it in a series made: alone the script draws its own)
    does = spec.inputs.some(p => gfxOf(p) === g && p.name !== 'before') ? 'changes' : 'draws';
    tag = `${does} ${BLOCK_GFX[g].many}`;
  } else if (category !== 'other' && takes) { does = 'reads'; tag = `reads ${BLOCK_GFX[category].many}`; }
  else { does = rest.does; tag = TAG[does as keyof typeof TAG]; }
  return { category, does, tag, why, given: !!said, ...(problem ? { problem } : {}) };
}

/** The order of two scripts in a list of them: by category, then by what they do there, then by what they are called
 *  (numbers in a name counted as numbers: frame2 before frame10). */
export function scriptSortCompare(a: { sort: ScriptSort; title: string }, b: { sort: ScriptSort; title: string }): number {
  return SCRIPT_CATEGORIES.indexOf(a.sort.category) - SCRIPT_CATEGORIES.indexOf(b.sort.category)
    || DOES_ORDER.indexOf(a.sort.does) - DOES_ORDER.indexOf(b.sort.does)
    || a.title.localeCompare(b.title, 'en', { numeric: true, sensitivity: 'base' });
}
