/* =====================================================================
 * A block of graphics made by a script (spec 10.7, Grafik ur ett skript): the Inspector's Script in an Assembler
 * project gives a block marked as sprites, a charset, a bitmap or a screen a script that makes its graphics. The block
 * becomes a script block (asm-script-blocks.ts) whose output is those graphics, under the block's own label: the
 * script makes as many sprites or chars as it likes, and the block's lines grow or shrink with what it makes, each time
 * it runs. The script declares the output with a graphics type (script-block.ts): `@out frames: sprite[]`.
 *
 *     // @script spin                         the block, after its script was chosen
 *     // @out sprites = ship
 *     // @out count   = ship_count
 *     // @generated 1a2b3c4d 5e6f7a8b …
 *             .align $40
 *     // @block sprite
 *     ship:
 *             // sprites: sprite[frames] · the frames
 *             // sprite 0 of 8: 24×21
 *             .byte %00000000, %01111110, %00000000
 *             …
 *     // @end
 *     .const ship_count = $08
 *     // @endscript
 * ===================================================================== */
import type { BlockKind, ScriptCode } from './types';
import { langIs } from './code-lang';
import { ASM_BLOCK_INFO, asmBlockMarks, type AsmLineEdit } from './asm-blocks';
import { GFX_BEFORE, isBlockGfx, madeOutputs, madeSeriesInput, madeSource, madeSpecFits, madeSpecMoves, noneMade, type AsmMadeKind } from './asm-made-kinds';
import { asmScriptBlocks, blockChainSources, blockChainTakes, scriptBlockHeadLines, scriptBlockLabel, type AsmScriptBlock, type BlockScript, type BlockStep, type BlockWorld, type ScriptBlockJob } from './asm-script-blocks';
import { BLOCK_GFX, blockBytes, blockTypeBase, blockValue, scriptBlockSpec, type BlockGfx, type BlockPort, type ScriptBlockSpec } from './script-block';
import type { ScriptTemplate } from './script-templates';
import { OPC } from './cpu/opcodes';

/** the graphics a block marked as sprites, a charset, a bitmap or a screen is, as a script's output type says them */
export const ASM_GFX_OF: Readonly<Partial<Record<BlockKind, BlockGfx>>> = { sprite: 'sprite', charset: 'char', bitmap: 'bitmap', screen: 'screen' };

/** A script's outputs that make graphics of a kind: one of them, or a series of them (a sprite block: sprite or
 *  sprite[]; a charset: char[], or a char). */
export const gfxOutputs = (spec: ScriptBlockSpec, gfx: AsmMadeKind): BlockPort[] => madeOutputs(spec, gfx);

/** A script can make a block of graphics of a kind: it declares an output of them (what else it declares is read when
 *  it runs, and said then). */
export const gfxScriptFits = (s: Pick<BlockScript, 'source' | 'code'>, gfx: AsmMadeKind): boolean => madeSpecFits(scriptBlockSpec(s.source, s.code), gfx);

/** what a block of graphics with a script in front of it is: the source with the script block in it, the lines of the
 *  source it takes (`from`-`to`, from 1: the block's mark and @end, with its label and .align above them), the script
 *  block, the output that makes the graphics and its label (the block's own), and the labels of the other outputs */
export interface AsmGfxWrap {
  text: string; from: number; to: number; block: AsmScriptBlock; output: string; label: string; outs: Record<string, string>;
  /** the lines that go before the script block (empty: none): the graphics drawn in the block, kept as `kept` for a
   *  script that moves graphics it is given, and an empty line */
  base: string[];
  /** (`placed`: they go after the script block instead, so that what it makes is at the block's address) */
  after: { at: number; lines: string[] } | null;
  kept: string | null;
  /** the inputs the head gives (those given, the kept graphics, and multicolor when the block's mark says it) */
  ins: Record<string, string>;
}

const MNEMONICS = new Set(OPC.map(o => o.mn));
/** a label alone on its line (Kick Assembler's with a colon, 64tass's without), a plain name: its name */
export const labelOf = (t: string): string | null => {
  const m = /^\s*([A-Za-z_]\w*):?\s*(?:(?:\/\/|;).*)?$/.exec(t);
  return m && !MNEMONICS.has(m[1].toUpperCase()) ? m[1] : null;
};
/** a label at the start of a line of the block, alone or with code after it (ship: .fill 64, 0; 64tass's ship .fill
 *  64, 0 from the line's first column): its name. Not a constant (name = 5). */
export const labelAt = (t: string): string | null => {
  const m = /^\s*([A-Za-z_]\w*):(?!=)/.exec(t) ?? /^([A-Za-z_]\w*)(?=\s|$)(?!\s*=)/.exec(t);
  return m && !MNEMONICS.has(m[1].toUpperCase()) ? m[1] : null;
};
const ALIGN = /^\s*\.align\s+(\$[0-9a-f]+|0x[0-9a-f]+|\d+)\s*(?:(?:\/\/|;).*)?$/i;
const alignOf = (t: string): number | null => { const m = ALIGN.exec(t); if (!m) return null; const s = m[1]; return s[0] === '$' ? parseInt(s.slice(1), 16) : /^0x/i.test(s) ? parseInt(s.slice(2), 16) : Number(s); };

/**
 * The block of graphics marked on line `markLine` of a source put in a script block that calls `script`: the script's
 * head before the block's lines (the output that makes the graphics gets the block's label, the others the label with
 * their name after it: ship_count), @endscript after them. The block's lines are its mark's to its @end, and the label
 * and the .align Insert block writes just above its mark (the script block writes them again). Nothing is run: the
 * block's lines are still the hand's, not the script's (scriptBlockRun with the block writes the script's in their
 * place). `given`: inputs the head gives besides (Insert block's fields: frames = 8), those the script declares and
 * that are not empty; the graphics kept for a script that moves them, and their multicolor, are the block's own and
 * go before them. `placed`: the block was given its address just now (Insert at…), and
 * what the script makes is to be there: the graphics kept go after it. `problem`: the block cannot have a script (what to
 * do is said).
 */
export function asmGfxWrap(text: string, file: string, markLine: number, script: BlockScript, world: BlockWorld, given: Readonly<Record<string, string>> = {}, placed = false): AsmGfxWrap | { problem: string } {
  const lines = text.split(/\r?\n/), nl = /\r\n/.test(text) ? '\r\n' : '\n', cm = langIs(world.lang) === '64tass' ? ';' : '//';
  const mark = asmBlockMarks([{ path: file, text }]).marks.find(m => m.line === markLine);
  const gfx = mark ? ASM_GFX_OF[mark.kind] : undefined;
  if (!mark || !gfx) return { problem: `${file} line ${markLine} is no mark of sprites, a charset, a bitmap or a screen` };
  if (mark.end > lines.length || !/^\s*(?:\/\/|;)\s*@end\b/.test(lines[mark.end - 1] ?? '')) return { problem: `the block on ${file} line ${markLine} has no ${cm} @end: put one after its last line, so that it is known which lines the script makes` };
  const inside = asmScriptBlocks([{ path: file, text }]).blocks.find(b => markLine >= b.line && markLine <= b.last);
  if (inside) return { problem: `the block is in the script block of ${inside.script || 'no script'} (line ${inside.line}) already` };
  const spec = scriptBlockSpec(script.source, script.code), made = gfxOutputs(spec, gfx);
  if (!made.length) return { problem: noneMade(script, gfx) };
  // the block's lines: its mark to its @end, the label and the .align just above it
  let from = markLine, label: string | null = null;
  const above = from > 1 ? labelOf(lines[from - 2]) : null;
  if (above) { label = above; from--; }
  const kind = mark.kind as keyof typeof ASM_BLOCK_INFO;
  if (from > 1 && alignOf(lines[from - 2]) === ASM_BLOCK_INFO[kind].align) from--;
  if (!label) for (let l = markLine + 1; l < mark.end && !label; l++) label = labelAt(lines[l - 1]);
  const output = made[0];
  const had = label != null && world.defs.has(label);
  label ??= scriptBlockLabel(world, output.name, false);
  const ordered = gfxBlockOuts(spec, output, label, world);
  // a script that moves graphics it is given (a sprite turned round) gets the ones drawn in the block: kept as a block
  // of their own before it, under the label with _base after it (its lines as they were, the label's name changed)
  const ins: Record<string, string> = {}, src = gfxSourceInput(spec, gfx);
  for (const p of spec.inputs) { const v = given[p.name]?.trim(); if (v) ins[p.name] = v; }
  let base: string[] = [], kept: string | null = null;
  // (the copy has one label, the block's own with _base after it, a free name: any other among its lines is left out of
  // it, so that no name is defined twice and the label's table is the whole block)
  const own = lines.slice(from - 1, mark.end), at = own.findIndex(t => (labelOf(t) ?? labelAt(t)) === label);
  if (src && had && at >= 0 && gfxDrawn(world, file, label, markLine, mark.end, gfx === 'screen')) {
    const to = scriptBlockLabel(world, `${label}_base`, false, new Set(Object.values(ordered)));
    kept = to;
    base = [];
    own.forEach((t, k) => {
      const n = labelOf(t) ?? labelAt(t);
      if (k === at) base.push(t.replace(new RegExp(`^(\\s*)${label}(?=:|\\s|$)`), (_m, sp: string) => sp + to));
      else if (!n) base.push(t);
      // (another label: alone on its line the line goes, before code it is spaces)
      else if (labelOf(t) == null) base.push(t.replace(new RegExp(`^(\\s*)${n}:?`), m => ' '.repeat(m.length)));
    });
    base.push('');
    ins[src.name] = kept;
    const mc = spec.inputs.find(p => p.name === 'multicolor' && p.type.kind === 'num' && p.type.of === 'bool');
    if (mc && mark.props.mc === true) ins[mc.name] = 'true';
  }
  const head = scriptBlockHeadLines({ world, script, ins, outs: ordered });
  const after = placed && base.length ? { at: mark.end + 1, lines: ['', ...base.slice(0, -1)] } : null;
  if (after) base = [];
  const next = [...lines.slice(0, from - 1), ...base, ...head, ...lines.slice(from - 1, mark.end), `${cm} @endscript`, ...(after?.lines ?? []), ...lines.slice(mark.end)];
  const wrapped = next.join(nl);
  const block = asmScriptBlocks([{ path: file, text: wrapped }]).blocks.find(b => b.line === from + base.length);
  if (!block) return { problem: 'the script block could not be read back' };
  return { text: wrapped, from, to: mark.end, block, output: output.name, label, outs: ordered, base, after, kept, ins };
}

/** The input a script takes graphics of a kind in, to move them (a sprite turned round): its first input of that
 *  kind, or of a series of them. */
export const gfxSourceInput = (spec: ScriptBlockSpec, gfx: AsmMadeKind): BlockPort | null => madeSource(spec, gfx);
export { GFX_BEFORE };
/** the input of a script that takes the graphics a script before it in a series made: the one it moves (its source),
 *  else the one named before */
export const gfxSeriesInput = (spec: ScriptBlockSpec, gfx: AsmMadeKind): BlockPort | null => madeSeriesInput(spec, gfx);

/** whether the block of graphics on lines `from`-`to` of a file has a pixel drawn: a byte that is not 0 among the
 *  bytes from its label on that those lines write (as the last check has them); a screen (`cells`) a cell that is not
 *  as the first one is (a cleared screen is all spaces, or all @) */
function gfxDrawn(world: BlockWorld, file: string, label: string, from: number, to: number, cells = false): boolean {
  const c = world.check, at = world.names.get(label);
  if (!c || at == null) return false;
  for (let a = at; a < Math.min(0x10000, at + 0x4000); a++) {
    const w = world.where(a);
    if (!w || w.file !== file || w.line < from - 2 || w.line > to) return false;
    if (cells ? c.asm.mem[a] !== c.asm.mem[at] : c.asm.mem[a]) return true;
  }
  return false;
}

/** The labels a script's outputs get in a block of graphics, in the order it declares them: the output that makes the
 *  graphics the block's label, each other one the label and its name after it (ship_count), a new name: one the
 *  sources do not have, or one of `own` (the labels the block's lines have now, which go with them). In a block that is
 *  no graphics (`data`) a script's other tables are not written unless the block had them (`had`: the outputs it
 *  writes now): the block is one table, and a script that gives it in three ways gives it once. Its constants are. */
export function gfxBlockOuts(spec: ScriptBlockSpec, output: BlockPort, label: string, world: BlockWorld, own: ReadonlySet<string> = new Set(), data: { had: readonly string[] } | null = null): Record<string, string> {
  const outs: Record<string, string> = { [output.name]: label }, taken = new Set<string>([label]);
  for (const p of spec.outputs) {
    if (p === output || (data && !data.had.includes(p.name) && !(p.type.kind === 'num' && p.type.of === 'number'))) continue;
    const lohi = p.type.kind === 'list' && !!p.type.lohi, want = `${label}_${p.name}`;
    const mine = !taken.has(want) && (lohi ? [`${want}_lo`, `${want}_hi`] : [want]).every(x => own.has(x));
    const l = mine ? want : scriptBlockLabel(world, want, lohi, taken);
    outs[p.name] = l;
    for (const x of lohi ? [`${l}_lo`, `${l}_hi`] : [l]) taken.add(x);
  }
  return Object.fromEntries(spec.outputs.filter(p => p.name in outs).map(p => [p.name, outs[p.name]]));
}

/**
 * A script block of graphics given another script: the labels its outputs get (the one that makes the graphics the
 * label the block's graphics have now: the label of the output of its script that made them, else its first output's;
 * the others as gfxBlockOuts gives them, the block's own labels free for them), and the inputs it is given: those of
 * the block's own the new script has too (of the same type, when the old one is known: frames stays as it was), and
 * for one that moves graphics it is given, the ones kept as the label with _base after it (asmGfxWrap), multicolor
 * with them when their mark says so. `old`: the script it calls now (null: there is none of its name). `problem`: the
 * new script makes no graphics of the kind.
 */
export function asmGfxSwitch(block: AsmScriptBlock, world: BlockWorld, script: BlockScript, gfx: AsmMadeKind, old: BlockScript | null): { outs: Record<string, string>; label: string; ins: Record<string, string> } | { problem: string } {
  const spec = scriptBlockSpec(script.source, script.code), made = gfxOutputs(spec, gfx);
  if (!made.length) return { problem: noneMade(script, gfx) };
  const oldSpec = old ? scriptBlockSpec(old.source, old.code) : null;
  const was = oldSpec ? gfxOutputs(oldSpec, gfx).map(p => p.name) : [];
  const label = (was.map(n => block.outs.find(o => o.name === n)).find(o => o) ?? block.outs[0])?.label ?? scriptBlockLabel(world, made[0].name, false);
  const own = new Set(block.outs.flatMap(o => [o.label, `${o.label}_lo`, `${o.label}_hi`]));
  const ins: Record<string, string> = {};
  for (const p of spec.inputs) {
    const given = block.ins.find(i => i.name === p.name), before = oldSpec?.inputs.find(q => q.name === p.name);
    if (given && given.value.trim() && (!oldSpec || (before && blockTypeBase(before.type) === blockTypeBase(p.type)))) ins[p.name] = given.value.trim();
  }
  const src = gfxSourceInput(spec, gfx), kept = `${label}_base`, where = world.defs.get(kept)?.[0];
  // (a block that is no graphics: what the script before was given as its data, by whatever name it takes it)
  const from = src && !isBlockGfx(gfx) && oldSpec ? gfxSourceInput(oldSpec, gfx) : null, data = from ? block.ins.find(i => i.name === from.name)?.value.trim() : '';
  if (src && data && !(src.name in ins)) ins[src.name] = data;
  if (src && !(src.name in ins) && where) {
    ins[src.name] = kept;
    const f = world.files.find(x => x.path === where.file), mc = spec.inputs.find(p => p.name === 'multicolor' && p.type.kind === 'num' && p.type.of === 'bool');
    const mark = f ? asmBlockMarks([f]).marks.find(m => m.line <= where.line && m.end >= where.line) ?? asmBlockMarks([f]).marks.find(m => m.line === where.line + 1) : undefined;
    if (mc && !(mc.name in ins) && mark?.props.mc === true) ins[mc.name] = 'true';
  }
  return { outs: gfxBlockOuts(spec, made[0], label, world, own, isBlockGfx(gfx) ? null : { had: block.outs.map(o => o.name) }), label, ins };
}

/* ---- scripts in series in a block of graphics (the Inspector's Then, spec 10.7 Skript i serie) ---- */

/** A script can go on with graphics of a kind that a script before it made: it takes them in (an input of them, or of
 *  a series of them) and makes them (an output of them). */
export function gfxScriptMoves(s: Pick<BlockScript, 'source' | 'code'>, gfx: AsmMadeKind): boolean {
  return madeSpecMoves(scriptBlockSpec(s.source, s.code), gfx);
}

/** a script of a block of graphics whose scripts run in series: the values the block gives its inputs, and what it
 *  takes from the scripts before it (null or missing: not said yet, a script just put there) */
export interface AsmGfxStep { script: BlockScript; ins: Readonly<Record<string, string>>; takes?: Readonly<Record<string, string>> | null }

/**
 * A script block of graphics with its scripts in series as `steps` has them (the first first; one of them: no series):
 * a script added after the last, one taken out, one given another script. Each script after the first keeps what it
 * took from the ones before it where that can still be taken, and one that takes none of their outputs (a new one, or
 * one whose script before it changed) takes them as blockChainTakes gives them: the graphics of the script before it
 * in its input of them, and frames, cols and rows as the ones before were given; its input multicolor is true when the
 * graphics it takes are multicolour by their type. The block's outputs are the last script's: the one that makes the
 * graphics keeps the label the block's graphics have now (`oldLast`: the script that made them, when it is known),
 * the others as gfxBlockOuts gives them. `problem`: the last script makes no graphics of the kind, or a script takes
 * nothing of what the one before it gives.
 */
export function asmGfxSeries(block: AsmScriptBlock, world: BlockWorld, gfx: AsmMadeKind, steps: readonly AsmGfxStep[], oldLast: BlockScript | null): { ins: Record<string, string>; then: BlockStep[]; outs: Record<string, string>; label: string } | { problem: string } {
  const specs = steps.map(x => scriptBlockSpec(x.script.source, x.script.code)), n = steps.length;
  const lastSpec = specs[n - 1], made = gfxOutputs(lastSpec, gfx), last = steps[n - 1].script;
  if (!made.length) return { problem: noneMade(last, gfx) };
  const written = (sp: ScriptBlockSpec, given: Readonly<Record<string, string>>) => Object.fromEntries(sp.inputs.filter(p => (given[p.name] ?? '').trim()).map(p => [p.name, given[p.name].trim()]));
  const then: BlockStep[] = [];
  for (let k = 1; k < n; k++) {
    const x = steps[k], sp = specs[k], before = specs.slice(0, k), ins = written(sp, x.ins), takes: Record<string, string> = {};
    const source = (name: string, from: string) => { const p = sp.inputs.find(q => q.name === name); return p ? blockChainSources(before, p).find(c => c.from === from) ?? null : null; };
    for (const [name, from] of Object.entries(x.takes ?? {})) if (source(name, from)) takes[name] = from;
    const fed = () => Object.entries(takes).some(([name, from]) => source(name, from)?.input === false);
    if (!x.takes || !fed()) Object.assign(takes, blockChainTakes(before, sp, { ...ins, ...takes }));
    // (its input of graphics has a value written: what the script before it makes takes its place)
    const src = gfxSeriesInput(sp, gfx);
    if (!fed() && src) { const c = blockChainSources(before, src).find(y => !y.input && y.step === k - 1); if (c) takes[src.name] = c.from; }
    if (!fed()) return { problem: `the script "${x.script.name}" can take nothing of what the script "${steps[k - 1].script.name}" gives (${specs[k - 1].outputs.map(p => `${p.name}: ${p.typeText}`).join(', ') || 'no output'}): ${sp.inputs.length ? `its inputs are ${sp.inputs.map(p => `${p.name}: ${p.typeText}`).join(', ')}` : 'it declares no input'}` };
    for (const name of Object.keys(takes)) delete ins[name];
    const mc = sp.inputs.find(p => p.name === 'multicolor' && p.type.kind === 'num' && p.type.of === 'bool'), from = src && takes[src.name] ? source(src.name, takes[src.name]) : null;
    const g = from?.port.type.kind === 'gfx' ? from.port.type : from?.port.type.kind === 'list' && from.port.type.of.kind === 'gfx' ? from.port.type.of : null;
    if (mc && !(mc.name in ins) && !(mc.name in takes) && g?.mc === true) ins[mc.name] = 'true';
    then.push({ script: x.script, ins, takes: Object.fromEntries(sp.inputs.filter(p => p.name in takes).map(p => [p.name, takes[p.name]])) });
  }
  const oldSpec = oldLast ? scriptBlockSpec(oldLast.source, oldLast.code) : null, was = oldSpec ? gfxOutputs(oldSpec, gfx).map(p => p.name) : [];
  const label = (was.map(n => block.outs.find(o => o.name === n)).find(o => o) ?? block.outs[0])?.label ?? scriptBlockLabel(world, made[0].name, false);
  const own = new Set(block.outs.flatMap(o => [o.label, `${o.label}_lo`, `${o.label}_hi`]));
  return { ins: written(specs[0], steps[0].ins), then, outs: gfxBlockOuts(lastSpec, made[0], label, world, own, isBlockGfx(gfx) ? null : { had: block.outs.map(o => o.name) }), label };
}

/** The edits that take a script block's own lines away and keep what it wrote: its head, its @generated and its
 *  @endscript lines go, its tables and graphics stay as lines of the source (the graphics a block of their own). */
export function asmScriptBlockUnwrap(block: AsmScriptBlock): AsmLineEdit[] {
  const edits: AsmLineEdit[] = [];
  for (let l = block.line; l <= block.head; l++) edits.push({ line: l, remove: true });
  if (block.made) edits.push({ line: block.made.line, remove: true });
  if (block.end != null) edits.push({ line: block.end, remove: true });
  return edits;
}

/** The edits that write a script block's head anew (its @script, @then, @in and @out lines) as a job has it (its
 *  scripts, their inputs, the outputs' labels), its lines left as they are. */
export function scriptBlockHeadEdits(block: AsmScriptBlock, job: Pick<ScriptBlockJob, 'script' | 'ins' | 'outs' | 'world' | 'then'>): AsmLineEdit[] {
  const head = scriptBlockHeadLines(job);
  const edits: AsmLineEdit[] = [{ at: block.line, text: head.join('\n') }];
  for (let l = block.line; l <= block.head; l++) edits.push({ line: l, remove: true });
  return edits;
}

/* ---- a new script for a block of graphics: one to start from (the Inspector's Script → New script) ---- */

const STARTER: Record<BlockGfx, { name: string; title: string; about: string }> = {
  sprite: { name: 'sprites_script', title: 'Sprites, for a block of sprites', about: 'Frames of a ball that grows: as many sprites as the input frames says, and the count as a constant' },
  char: { name: 'charset_script', title: 'A charset, for a charset block', about: 'Chars that fill from the bottom up, one row more each: as many as the input chars says' },
  bitmap: { name: 'bitmap_script', title: 'A bitmap, for a bitmap block', about: 'Rings around the middle of a hires bitmap, as wide as the input ring says' },
  screen: { name: 'screen_script', title: 'A screen, for a screen block', about: 'A screen of chars in a pattern: char codes from first, count of them, across and down' },
};

/** The lines of a new script that makes graphics of a kind, in JavaScript or Python. */
function starterLines(gfx: BlockGfx, py: boolean): string[] {
  const c = py ? '#' : '//', s = STARTER[gfx];
  const head = [
    `${c} ${s.title}: a script that makes the graphics of a block of an Assembler project.`,
    `${c} The Inspector's Script gives the block this script; the block's lines are then what the script gives`,
    `${c} (block.output), as many as it gives, each time it runs (▶ Run, or an input changed in the Inspector).`,
    `${c} The @in and @out lines say what it takes and gives. A row of pixels is a text: . not set, any other`,
    `${c} character set (multicolour: 0 to 3, half as many pixels), or a list of numbers; or give the bytes.`,
    '',
    `${c} @about ${s.about}`,
  ];
  switch (gfx) {
    case 'sprite': return [...head,
      `${c} @in  frames:  byte = 8          ${c} how many sprites: the frames of the animation`,
      `${c} @out sprites: sprite[frames]    ${c} the sprites, under the block's label`,
      `${c} @out count:   number            ${c} how many there are, as a constant the code can use`,
      '',
      ...(py ? [
        'import math',
        '',
        'frames = block.inputs.frames',
        'sprites = []',
        'for f in range(frames):',
        '    r = 2 + 8 * f / max(1, frames - 1)      # the ball\'s radius in this frame',
        '    sprites.append(["".join("#" if math.hypot(x - 11.5, y - 10) <= r else "." for x in range(24)) for y in range(21)])',
        'block.output("sprites", sprites)',
        'block.output("count", frames)',
        'print(f"{frames} sprites")',
      ] : [
        'const { frames } = block.inputs;',
        'const sprites = [];',
        'for (let f = 0; f < frames; f++) {',
        '  const r = 2 + (8 * f) / Math.max(1, frames - 1);   // the ball\'s radius in this frame',
        '  const rows = [];',
        '  for (let y = 0; y < 21; y++) {',
        '    let row = "";',
        '    for (let x = 0; x < 24; x++) row += Math.hypot(x - 11.5, y - 10) <= r ? "#" : ".";',
        '    rows.push(row);',
        '  }',
        '  sprites.push(rows);',
        '}',
        'block.output("sprites", sprites);',
        'block.output("count", frames);',
        'print(frames + " sprites");',
      ])];
    case 'char': return [...head,
      `${c} @in  chars:   word = 9          ${c} how many chars`,
      `${c} @out charset: char[chars]       ${c} the chars, under the block's label`,
      '',
      ...(py ? [
        'chars = block.inputs.chars',
        'charset = []',
        'for k in range(chars):',
        '    filled = round(8 * k / max(1, chars - 1))   # rows filled, from the bottom',
        '    charset.append(["########" if y >= 8 - filled else "........" for y in range(8)])',
        'block.output("charset", charset)',
        'print(f"{chars} chars")',
      ] : [
        'const { chars } = block.inputs;',
        'const charset = [];',
        'for (let k = 0; k < chars; k++) {',
        '  const filled = Math.round((8 * k) / Math.max(1, chars - 1));   // rows filled, from the bottom',
        '  charset.push(Array.from({ length: 8 }, (_, y) => (y >= 8 - filled ? "########" : "........")));',
        '}',
        'block.output("charset", charset);',
        'print(chars + " chars");',
      ])];
    case 'bitmap': return [...head,
      `${c} @in  ring:    byte = 8          ${c} how wide a ring is, in pixels`,
      `${c} @out picture: bitmap hires      ${c} the bitmap, under the block's label`,
      '',
      ...(py ? [
        'import math',
        '',
        'ring = max(1, block.inputs.ring)',
        'rows = ["".join("#" if int(math.hypot(x - 159.5, y - 99.5) / ring) % 2 == 0 else "." for x in range(320)) for y in range(200)]',
        'block.output("picture", rows)',
        'print("a bitmap of rings", ring, "pixels wide")',
      ] : [
        'const ring = Math.max(1, block.inputs.ring);',
        'const rows = [];',
        'for (let y = 0; y < 200; y++) {',
        '  let row = "";',
        '  for (let x = 0; x < 320; x++) row += Math.floor(Math.hypot(x - 159.5, y - 99.5) / ring) % 2 === 0 ? "#" : ".";',
        '  rows.push(row);',
        '}',
        'block.output("picture", rows);',
        'print("a bitmap of rings " + ring + " pixels wide");',
      ])];
    case 'screen': return [...head,
      `${c} @in  first:   byte = 0          ${c} the first char code`,
      `${c} @in  count:   byte = 8          ${c} how many char codes, one after the other`,
      `${c} @out screen:  screen            ${c} the screen, a char code a cell, under the block's label`,
      '',
      ...(py ? [
        'first, count = block.inputs.first, max(1, block.inputs.count)',
        'block.output("screen", [[(first + (x + y) % count) & 255 for x in range(40)] for y in range(25)])',
        'print(f"a screen of {count} chars from {first}")',
      ] : [
        'const { first } = block.inputs, count = Math.max(1, block.inputs.count);',
        'block.output("screen", Array.from({ length: 25 }, (_, y) => Array.from({ length: 40 }, (_, x) => (first + ((x + y) % count)) & 255)));',
        'print("a screen of " + count + " chars from " + first);',
      ])];
  }
}

/** A new script for a block of graphics of a kind (the Inspector's Script → New script), in JavaScript or Python: a
 *  template's copy goes in the project, and the block calls it. */
export function gfxScriptStarter(gfx: BlockGfx, code: Extract<ScriptCode, 'js' | 'py'>): ScriptTemplate {
  const s = STARTER[gfx];
  return { name: s.name, title: s.title, about: s.about, source: `${starterLines(gfx, code === 'py').join('\n')}\n`, code, pads: [] };
}

/* ---- the frames a script makes, before its block is in the source (Insert block's preview) ---- */

/** What a script that makes graphics of a kind gave, as their frames are drawn from it (the Inspector's player reads the
 *  same from the block's lines): the graphics' bytes, how many frames there are (its count), the colours it gives with
 *  them (a screen's or a tile's colour RAM, a bitmap's colour cycle), whether they are multicolour, and a charset's
 *  tile (its cols and rows inputs). */
export interface GfxScriptGives {
  bytes: Uint8Array; count: number | null; colorram: Uint8Array | null; cycle: Uint8Array | null; mc: boolean;
  tile: { cols: number; rows: number } | null;
}

/**
 * The frames' bytes from a run of a script that makes graphics of a kind: its first output of them (as its block
 * writes them: blockValue, then blockBytes), its output count, colorram and cycle when it gives them, multicolour as
 * the output's type says, else as its input multicolor is, and the tile of a charset as its inputs cols and rows are.
 * `inputs`: those it ran with. A value it gave that its type does not take is a BlockError, as when its block is
 * written.
 */
export function gfxScriptGives(spec: ScriptBlockSpec, gfx: BlockGfx, outputs: Readonly<Record<string, unknown>>, inputs: Readonly<Record<string, unknown>>): GfxScriptGives {
  const made = gfxOutputs(spec, gfx)[0];
  if (!made) throw new Error(`the script makes no ${BLOCK_GFX[gfx].many}`);
  if (!(made.name in outputs)) throw new Error(`the script gave no output ${made.name}: block.output("${made.name}", …) gives it`);
  const bytesOf = (p: BlockPort | undefined): Uint8Array | null => (p && p.name in outputs && outputs[p.name] != null ? blockBytes(p.type, blockValue(p.type, outputs[p.name], p.name, inputs), inputs) : null);
  const port = (name: string) => spec.outputs.find(p => p.name === name);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const c = port('count'), count = c && c.type.kind === 'num' ? num(outputs[c.name]) : null;
  const g = made.type.kind === 'gfx' ? made.type : made.type.kind === 'list' && made.type.of.kind === 'gfx' ? made.type.of : null;
  const cols = num(inputs.cols), rows = num(inputs.rows);
  return {
    bytes: bytesOf(made) ?? new Uint8Array(0), count: count == null ? null : Math.max(0, Math.floor(count)),
    colorram: bytesOf(port('colorram')), cycle: gfx === 'bitmap' ? bytesOf(port('cycle')) : null,
    mc: g?.mc ?? inputs.multicolor === true,
    tile: gfx === 'char' && cols != null && rows != null && cols >= 1 && rows >= 1 ? { cols: Math.floor(cols), rows: Math.floor(rows) } : null,
  };
}

/** The value a script that moves graphics is given for its input of them (gfxSourceInput), from their bytes: each of
 *  them its bytes (a sprite's 64, the last one's 63 will do), as many as there are whole ones for a series of them,
 *  the first for one alone. */
export function gfxSourceValue(input: BlockPort, gfx: BlockGfx, bytes: ArrayLike<number>): number[] | number[][] {
  const size = BLOCK_GFX[gfx].bytes, n = gfx === 'sprite' ? Math.floor((bytes.length + 1) / size) : Math.floor(bytes.length / size);
  const one = (k: number) => { const a = Array.from({ length: size }, (_, i) => (k * size + i < bytes.length ? bytes[k * size + i] : 0)); return a; };
  if (input.type.kind === 'list') return Array.from({ length: n }, (_, k) => one(k));
  return one(0);
}
