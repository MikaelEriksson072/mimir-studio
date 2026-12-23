/* =====================================================================
 * A marked block of an Assembler source (`// @block sprite` … `// @end`, spec 10.7) copied or deleted by the line over
 * it (⧉ Copy…, ✕ Delete…), as a script block is. A block with no script has no head to run again: its copy is its own
 * lines under names of its own, right after it. A block inside a script block has no line of its own: its script block's
 * line copies and deletes it with the script.
 *
 * A block's lines are its mark's to its @end, and what is just above the mark for it. Insert block writes its `.align`,
 * its `* =` and, of music, the variable or the init and play labels there; a source from the re-assembler has a heading
 * (`// ---- Sprites · $2000-$20ff ----`) there, and its `.pc =` inside the block.
 * ===================================================================== */
import type { ScriptLang } from './types';
import { ASM_BLOCK_INFO, asmLabel, type AsmBlockKind, type AsmBlockMark } from './asm-blocks';
import { labelOf } from './asm-gfx-scripts';
import { asmNames } from './asm-names';
import { asmScriptBlockAt, asmScriptBlocks, blockNameTaken, linesRemoval, scriptBlockLabel, type AsmScriptBlock, type BlockWorld, type ScriptBlockRemoval } from './asm-script-blocks';
import { langIs } from './code-lang';

/** the marked blocks that are in no script block: those with Copy… and Delete… on a line of their own */
export const asmLoneMarks = (marks: readonly AsmBlockMark[], blocks: readonly AsmScriptBlock[]): AsmBlockMark[] =>
  marks.filter(m => !asmScriptBlockAt(blocks, m.file, m.line));

const ORG = /^\s*(?:\*\s*=(?!=)|\.pc\s*=)/i, END = /^\s*(?:\/\/|;)\s*@end\b/, NOTHING = /^\s*(?:(?:\/\/|;).*)?$/;
const ALIGN = /^\s*\.align\s+(?:\$([0-9a-f]+)|(\d+))\s*(?:(?:\/\/|;).*)?$/i;
/** a line that only gives a name a value: no byte is where it stands */
const VALUE = /^\s*(?:\.(?:var|const|label)\s+[A-Za-z_]\w*\s*=|[A-Za-z_]\w*\s*:?=(?!=))/;
/** what Insert block writes over music's `* =`: the variable the .sid is read into, or where its init and play are */
const MUSIC = /^\s*(?:\.var\s+\w+\s*=\s*LoadSid\(|(?:\.label\s+)?\w+_(?:init|play)\s*=(?!=))/;
/** what it writes over the screen and the colours of a picture */
const PICTURE = /^\s*(?:\/\/|;) its (?:screen|colours): /;
/** the re-assembler's heading over a block */
const HEADING = /^\s*(?:\/\/|;) -{4} .* -{4,}\s*$/;

/** A block's lines in its source (from 1) */
export interface AsmBlockLines {
  mark: AsmBlockMark;
  /** its first line, with what belongs to it above its mark, and its last (its @end) */
  from: number; to: number;
  /** the line of the `* =` (`.pc =`) it is placed by, just above its mark or inside it before its bytes; null: none */
  org: number | null;
  /** its first line is a heading (what the block is and where: not a copy's) */
  heading: boolean;
  /** a `* =` further down in it: its bytes are in more than one place (the last one's line) */
  split: number | null;
}

/** The lines of the block marked on line `line`, or why they cannot be told. */
export function asmBlockLines(text: string, mark: AsmBlockMark, lang: ScriptLang): AsmBlockLines | { problem: string } {
  const lines = text.split(/\r?\n/), at = (l: number) => lines[l - 1] ?? '';
  if (!END.test(at(mark.end))) return { problem: `The block on ${mark.file} line ${mark.line} has no ${langIs(lang) === '64tass' ? ';' : '//'} @end: put one after its last line, so that it is known where it ends` };
  let from = mark.line, org: number | null = null;
  if (from > 1 && labelOf(at(from - 1))) from--;
  const al = ALIGN.exec(at(from - 1)), n = al ? (al[1] ? parseInt(al[1], 16) : Number(al[2])) : 0;
  if (from > 1 && n > 1 && n === alignOf(mark)) from--;
  else if (from > 1 && ORG.test(at(from - 1))) org = --from;
  if (mark.kind === 'music') while (from > 1 && MUSIC.test(at(from - 1))) from--;
  const heading = from > 1 && HEADING.test(at(from - 1));
  if (heading || (from > 1 && PICTURE.test(at(from - 1)))) from--;
  // (inside it: the first line that is no comment or label)
  let split: number | null = null, bytes = false;
  for (let l = mark.line + 1; l < mark.end; l++) {
    const t = at(l);
    if (ORG.test(t)) { if (org == null && !bytes) org = l; else split = l; }
    else if (!NOTHING.test(t) && !VALUE.test(t) && !labelOf(t)) bytes = true;
  }
  return { mark, from, to: mark.end, org, heading, split };
}
/** the addresses the VIC takes a block of this kind at (1: anywhere) */
const alignOf = (m: AsmBlockMark): number => ASM_BLOCK_INFO[m.kind as AsmBlockKind]?.align ?? 1;

/* ---- deleted ---- */

/** What deleting a marked block takes away, who names it, and what is worth knowing first */
export interface AsmBlockRemoval extends ScriptBlockRemoval {
  /** its `* =` line stays (the line): what comes after the block is placed by it */
  org: number | null;
  /** that line's text when it is inside the block: it is left in the block's place (null: it is above the lines taken) */
  keep: string | null;
  /** the script blocks that take the block's values as an input (what they were given to start from) */
  readers: { script: string; file: string; line: number }[];
}

/**
 * A marked block's removal: its lines, the names they define and the code that names them (scriptBlockRemoval's rules).
 * The `* =` just above it goes too when nothing is placed by it after the block (another `* =`, or the source's end);
 * else it stays, with what is above it, so that what follows is where it was.
 */
export function asmBlockRemoval(files: readonly { path: string; text: string }[], lang: ScriptLang, b: AsmBlockLines): AsmBlockRemoval {
  const file = b.mark.file, lines = (files.find(f => f.path === file)?.text ?? '').split(/\r?\n/);
  let from = b.from, org: number | null = null, keep: string | null = null;
  const last = b.split ?? b.org;
  if (last != null) {
    const next = lines.slice(b.to).find(t => !NOTHING.test(t) && !VALUE.test(t));
    if (next != null && !ORG.test(next)) { org = last; if (last < b.mark.line) from = last + 1; else keep = lines[last - 1]; }
  }
  const r = linesRemoval(files, lang, file, from, b.to, []), names = new Set(r.names);
  const readers = asmScriptBlocks(files).blocks.filter(s => [...s.ins, ...s.then.flatMap(t => t.ins)].some(i => (i.value.match(/[A-Za-z_]\w*/g) ?? []).some(w => names.has(w))))
    .map(s => ({ script: s.script, file: s.file, line: s.line }));
  // (with a line left in its place the empty line after it stays too)
  return { ...r, ...(keep != null ? { to: b.to } : {}), org, keep, readers };
}

/* ---- copied ---- */

/** the names a block's lines define (64tass's _local ones are their label's) */
const namesOf = (text: string, lang: ScriptLang): string[] =>
  [...new Set(asmNames(text, lang).filter(n => n.def && !(langIs(lang) === '64tass' && n.name[0] === '_')).map(n => n.name))];

/** the name a block goes by among those it defines: the one the most others start with (tune, of tune_init and
 *  tune_play), also when only its two halves have it (wave, of wave_lo and wave_hi) */
function stemOf(names: readonly string[]): string {
  const under = (l: string) => names.filter(x => x.startsWith(`${l}_`)).length;
  return [...names, ...names.filter(n => /._(?:lo|hi)$/.test(n)).map(n => n.slice(0, -3))].reduce((best, l) => (under(l) > under(best) ? l : best), names[0] ?? '');
}

/** What a copy of a marked block is: the lines that go in after it, and what they are called */
export interface AsmBlockCopy {
  /** the names in the block and in the copy (one of its own when the block has none: `from` is empty) */
  names: { from: string; to: string }[];
  /** the copy's lines, and the line they go after (the block's @end) */
  lines: string[]; after: number;
  /** the copy's first line in the source (from 1) */
  at: number;
  /** the block's `* =` line, which the copy does not have (null: it has none) */
  org: string | null;
  /** why it cannot be copied under that name (null: it can) */
  problem: string | null;
}

/**
 * A copy of a marked block named `name`, right after it. The names it defines, and its own uses of them, are made from
 * that name (tune_init: name_init; one that does not start with the block's name is put after the new one, or gets the
 * same ending: spr_2000 and spr_2040 to spr_2000_2 and spr_2040_2). A `* =`
 * is not copied, since two blocks cannot be at one address: graphics get the `.align` they need in its place.
 */
export function asmBlockCopy(world: BlockWorld, b: AsmBlockLines, name: string): AsmBlockCopy {
  const { lang } = world, all = (world.files.find(f => f.path === b.mark.file)?.text ?? '').split(/\r?\n/);
  const first = b.from + (b.heading ? 1 : 0), own = all.slice(first - 1, b.to), had = namesOf(own.join('\n'), lang), stem = stemOf(had);
  const ending = stem && name.startsWith(`${stem}_`) ? name.slice(stem.length) : '';
  const names = had.length ? had.map(n => ({ from: n, to: n === stem ? name : n.startsWith(`${stem}_`) ? name + n.slice(stem.length) : ending ? n + ending : `${name}_${n}` })) : [{ from: '', to: name }];
  const to = new Map(names.map(n => [n.from, n.to]));
  const lines = [...own];
  // (from the last name on a line to the first: the columns before it stay)
  for (const n of asmNames(own.join('\n'), lang).reverse()) {
    const l = to.get(n.name);
    if (l != null) lines[n.line - 1] = lines[n.line - 1].slice(0, n.col - 1) + l + lines[n.line - 1].slice(n.col - 1 + n.name.length);
  }
  // (its .align goes before its mark, so that the bytes it skips are not the block's)
  if (b.org != null) lines.splice(b.org - first, 1);
  const mark = b.mark.line - first - (b.org != null && b.org < b.mark.line ? 1 : 0);
  if (!had.length) lines.splice(mark + 1, 0, langIs(lang) === '64tass' ? name : `${name}:`);
  if (b.org != null && alignOf(b.mark) > 1) lines.splice(mark, 0, `        .align $${alignOf(b.mark).toString(16)}`);
  // an empty line before it, and after it where the next line has text
  const next = all[b.to];
  const copy = { names, lines: ['', ...lines, ...(next?.trim() ? [''] : [])], after: b.to, at: b.to + 2, org: b.org != null ? all[b.org - 1].trim() : null };
  const say = (problem: string | null): AsmBlockCopy => ({ ...copy, problem });
  if (b.split != null) return say(`the block's bytes are in more than one place (the * = on line ${b.split}): a copy of it would be where it is itself`);
  if (!name) return say('give the copy a name');
  if (asmLabel(name) !== name) return say(`"${name}" is no label (letters, digits and _, not a digit first or a mnemonic)`);
  const taken = blockNameTaken(world);
  for (const n of names) { const t = taken(n.to); if (t) return say(t); }
  return say(null);
}

/** the name offered for a copy: the block's own with the next free number after it (ship: ship_2); of a block with no
 *  name, its kind's */
export function asmBlockCopyName(world: BlockWorld, b: AsmBlockLines): string {
  const text = (world.files.find(f => f.path === b.mark.file)?.text ?? '').split(/\r?\n/).slice(b.from - 1, b.to).join('\n');
  const stem = stemOf(namesOf(text, world.lang));
  if (!stem) return scriptBlockLabel(world, b.mark.kind, false);
  // (four digits are an address: spr_2000)
  const m = /^(.*[^_\d]|.*_[0-9a-f]{4})_(\d{1,3})$/.exec(stem), base = m ? m[1] : stem, whole = { ...b, split: null };
  for (let i = m ? Number(m[2]) + 1 : 2; ; i++) if (!asmBlockCopy(world, whole, `${base}_${i}`).problem) return `${base}_${i}`;
}
