/* =====================================================================
 * The kinds of block the Inspector's Script makes in an Assembler project (spec 10.7, Grafik ur ett skript and Skript
 * för alla blocktyper): the graphics (sprites, a charset, a bitmap, a screen) and everything else a mark says (music,
 * data, a table, text, words, a fill). What each is called, which outputs of a script are its lines, and which input of
 * a script is given what the block has.
 *
 * A block that is no graphics is made by a script that gives a series of numbers, records or a text; its own data goes
 * to the script's input `data` (or `source`; else its first series that has no value of its own):
 *
 *     // @in  data: byte[]     the block's bytes as they were before the script
 *     // @out data: byte[]     the block's bytes from now on
 * ===================================================================== */
import type { BlockKind } from './types';
import { BLOCK_GFX, scriptBlockSpec, type BlockGfx, type BlockPort, type BlockType, type ScriptBlockSpec } from './script-block';
import type { BlockScript } from './asm-script-blocks';

/** the blocks that are no graphics */
export type AsmDataKind = 'music' | 'data' | 'table' | 'text' | 'words' | 'fill';
/** a kind of block a script can make */
export type AsmMadeKind = BlockGfx | AsmDataKind;

/** what a block marked as a kind is to a script that makes it (code has no mark, so it is none) */
export const ASM_MADE_OF: Readonly<Partial<Record<BlockKind, AsmMadeKind>>> = {
  sprite: 'sprite', charset: 'char', bitmap: 'bitmap', screen: 'screen', music: 'music', data: 'data', table: 'table', text: 'text', words: 'words', fill: 'fill',
};
export const ASM_MADE_KINDS: readonly AsmMadeKind[] = ['sprite', 'char', 'bitmap', 'screen', 'music', 'data', 'table', 'text', 'words', 'fill'];

export const isBlockGfx = (k: AsmMadeKind): k is BlockGfx => k in BLOCK_GFX;

/** what the lines of a block of a kind are called, one and many ("the block's sprites", "the block's bytes") */
const DATA_WORDS: Readonly<Record<AsmDataKind, { one: string; many: string }>> = {
  music: { one: 'byte', many: 'bytes' }, data: { one: 'byte', many: 'bytes' }, table: { one: 'value', many: 'values' },
  text: { one: 'text', many: 'texts' }, words: { one: 'word', many: 'words' }, fill: { one: 'byte', many: 'bytes' },
};
export const madeWords = (k: AsmMadeKind): { one: string; many: string } => (isBlockGfx(k) ? BLOCK_GFX[k] : DATA_WORDS[k]);

/** the type of an output that makes a block of a kind, as a script would declare it */
export const madeOutType = (k: AsmMadeKind): string => (isBlockGfx(k) ? (k === 'sprite' || k === 'char' ? `${k}[]` : k) : k === 'words' ? 'word[]' : k === 'text' ? 'text' : 'byte[]');

/** why a script cannot make a block of a kind: what it declares no output of, and the line that would */
export function noneMade(s: Pick<BlockScript, 'name' | 'code'>, k: AsmMadeKind): string {
  const cm = s.code === 'py' ? '#' : '//';
  return isBlockGfx(k) ? `the script "${s.name}" makes no ${BLOCK_GFX[k].many}: it declares no output of ${k} or ${k}[] (${cm} @out frames: ${k}[])`
    : `the script "${s.name}" makes no ${DATA_WORDS[k].many}: it declares no output that is a series of numbers, records or a text (${cm} @out data: ${madeOutType(k)})`;
}

const gfxOf = (t: BlockType): BlockGfx | null => (t.kind === 'gfx' ? t.of : t.kind === 'list' && t.of.kind === 'gfx' ? t.of.of : null);
export const isGfxPort = (p: BlockPort, gfx: BlockGfx): boolean => gfxOf(p.type) === gfx;

const isText = (t: BlockType): boolean => t.kind === 'text' || (t.kind === 'list' && t.of.kind === 'text');
const isWords = (t: BlockType): boolean => t.kind === 'list' && t.of.kind === 'num' && (t.of.of === 'word' || t.of.of === 'sword');
/** a type that is lines under one label: a series (not low and high bytes, which are two tables), a record, a text */
const isData = (t: BlockType): boolean => (t.kind === 'list' ? !t.lohi && t.of.kind !== 'gfx' : t.kind === 'record' || t.kind === 'text');

/** A script's outputs that can be a block of a kind that is no graphics, the likeliest first: a text for a text, words
 *  for words, numbers before texts for the others. None when the script draws graphics and takes no data in (its
 *  series are the graphics' colours). Music and a text are more than numbers: a script that takes no data in makes
 *  music when it gives bytes of any length (not a table, nor as many as an input says), and a text when it gives one. */
function dataOutputs(spec: ScriptBlockSpec, k: AsmDataKind): BlockPort[] {
  const takes = dataSource(spec) != null;
  if (!takes && spec.outputs.some(p => gfxOf(p.type))) return [];
  const rank = (p: BlockPort) => (k === 'text' ? +!isText(p.type) : k === 'words' ? (isWords(p.type) ? 0 : isText(p.type) ? 2 : 1) : +isText(p.type));
  const fits = spec.outputs.filter(p => {
    if (!isData(p.type)) return false;
    if (takes || (k !== 'text' && k !== 'music')) return true;
    return k === 'text' ? isText(p.type) : p.type.kind === 'list' && p.type.of.kind === 'num' && !isWords(p.type) && !p.type.table && !p.type.colours && p.type.count == null;
  });
  return fits.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(x => x.p);
}

/** The input of a script that a block that is no graphics gives its data: the one named data, else source, else the
 *  first series of any length that the script gives no value of its own (none, or an empty one). */
export function dataSource(spec: ScriptBlockSpec): BlockPort | null {
  const can = spec.inputs.filter(p => isData(p.type) && !(p.type.kind === 'text' && p.type.choices));
  const open = (p: BlockPort) => p.type.kind === 'list' && p.type.count == null && (p.default == null || /^\[\s*\]$/.test(p.default.trim()));
  return can.find(p => p.name === 'data') ?? can.find(p => p.name === 'source') ?? can.find(open) ?? null;
}

/** A script's outputs that make a block of a kind: graphics of it, one or a series of them, in the order they are
 *  declared; for one that is no graphics see dataOutputs. The first is the one that does. */
export const madeOutputs = (spec: ScriptBlockSpec, k: AsmMadeKind): BlockPort[] => (isBlockGfx(k) ? spec.outputs.filter(p => isGfxPort(p, k)) : dataOutputs(spec, k));

/** the name of an input of graphics that only a script before it in a series gives (spec 10.7, Skript i serie): a
 *  script that draws its own pictures joins them with the ones made before it. It is never given the graphics drawn
 *  in the block (madeSource leaves it out), so such a script alone draws its own as it did. */
export const GFX_BEFORE = 'before';

/** The input a script takes what the block has in, to go on from it: its first input of the graphics, or of a series of
 *  them; for a block that is no graphics dataSource. */
export const madeSource = (spec: ScriptBlockSpec, k: AsmMadeKind): BlockPort | null =>
  (isBlockGfx(k) ? spec.inputs.find(p => p.name !== GFX_BEFORE && isGfxPort(p, k)) ?? null : dataSource(spec));

/** the input of a script that takes what a script before it in a series made: the one it goes on from (its source),
 *  else, for graphics, the one named before */
export const madeSeriesInput = (spec: ScriptBlockSpec, k: AsmMadeKind): BlockPort | null =>
  madeSource(spec, k) ?? (isBlockGfx(k) ? spec.inputs.find(p => p.name === GFX_BEFORE && isGfxPort(p, k)) ?? null : null);

/** whether a script, by what it declares, can make a block of a kind, and whether it can go on with one a script before
 *  it made (it takes it in and makes it) */
export const madeSpecFits = (spec: ScriptBlockSpec, k: AsmMadeKind): boolean => madeOutputs(spec, k).length > 0;
export const madeSpecMoves = (spec: ScriptBlockSpec, k: AsmMadeKind): boolean => madeSpecFits(spec, k) && madeSeriesInput(spec, k) != null;
export const madeScriptFits = (s: Pick<BlockScript, 'source' | 'code'>, k: AsmMadeKind): boolean => madeSpecFits(scriptBlockSpec(s.source, s.code), k);
