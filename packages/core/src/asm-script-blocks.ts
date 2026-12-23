/* =====================================================================
 * Script blocks in an Assembler project's sources (spec 10.7): a block of the source that calls a script (JavaScript
 * or Python) and holds the tables the script gave. The call is written in the source, in comments, so that it is read,
 * changed and kept with the code:
 *
 *     // @script sine_table                    the script, by its name ("in quotes" when it has spaces)
 *     // @in  count  = TABLE_LEN               an input: a number, a name of the program, an expression
 *     // @in  source = ramp                    an input that is a series, a record or a text: a table of the source
 *     //                                       (its label; ramp[16]: 16 values from it, ramp+4: from its fifth byte),
 *     //                                       or written out: [1, 2, $ff], { x: 1, y: 2 }, "HELLO"
 *     // @out sine   = sin_tab                 an output and the label its table gets
 *     // @generated 1a2b3c4d 5e6f7a8b …        from here to @endscript the lines are Mimir's, written from what the
 *     // @block data                           script gave: each output a block of its own kind, with its label
 *     sin_tab:
 *             .byte $00, $03, …
 *     // @end
 *     // @endscript
 *
 * (`;` starts the comments in 64tass.) What the script takes and gives it declares itself (script-block.ts), with
 * types: the values are checked against them on the way in and on the way out.
 *
 * Scripts in series (spec 10.7, Skript i serie): a `@then` line in the block's head names a script that runs after the
 * one before it and takes what that one gave, to go on working with it. The `@in` lines after a `@then` are that
 * script's; one written with an arrow takes its value from the scripts before it, by the name of an output of theirs
 * (the nearest one before it that gives it; when none gives it, an input of that name of theirs, as it was given).
 * The block writes what the last script gives: the `@out` lines are its outputs.
 *
 *     // @script anim_star                     the first script: it draws the star
 *     // @in  frames = 8
 *     // @then anim_rotate                     the next: it takes the star's sprites and turns them round
 *     // @in  source <- sprites                its input source is the output sprites of the script before
 *     // @in  frames <- frames                 and as many frames as the star was given
 *     // @out sprites = star                   what the last script gives, under the block's labels
 *     // @generated …
 *
 * What keeps a block from doing harm:
 *   - a run changes nothing but the block's own lines (what else the script asks for is left undone and said);
 *   - an input is checked against its type before the script runs, an output when the script gives it, and nothing is
 *     written when one is wrong or missing;
 *   - a table is read to its end (the next label, the end of its `@block`, the first instruction), not past it, and
 *     never from the lines the block itself writes;
 *   - a label an output gets must be free in the sources;
 *   - before the lines go in, the sources are assembled with them: they must still assemble, each table must hold the
 *     bytes the script gave, and the inputs must read the same as before (scriptBlockFinish);
 *   - `@generated` keeps two sums: one of the lines Mimir wrote (lines changed by hand are not written over unasked),
 *     one of the script and the inputs (a block whose script or inputs have changed since says so: scriptBlockStates).
 * ===================================================================== */
import type { ScriptCode, ScriptLang, Vfs } from './types';
import { ASM_SOURCE, checkAsm, type AsmCheck, type AsmProblem } from './asm-project';
import { ASM_BLOCK_INFO, ASM_COLOURS_ROW_MAX, asmBlockText, asmCurve, asmEncodingAt, asmLabel, type AsmCurve, type AsmDataAs } from './asm-blocks';
import { asmNames } from './asm-names';
import { DEFAULT_ASM_FORMAT, asmFormat, type AsmFormatRules } from './asm-format';
import { OPC } from './cpu/opcodes';
import { langIs } from './code-lang';
import { textBytes } from './c64/text';
import { h2, h4 } from './util/hex';
import {
  BLOCK_BYTES, BLOCK_GFX, BlockError, blockBytes, blockChoiceOf, blockChoices, blockFromWritten, blockTypeBase, blockNumber, blockRead, blockTypeSize, blockTypeTakes, blockValue, blockValueText, parseBlockWritten, scriptBlockSpec,
  type BlockChoice, type BlockCode, type BlockGfx, type BlockPort, type BlockType, type ScriptBlockResult, type ScriptBlockSpec,
} from './script-block';

/** the block each kind of graphics is written as */
const GFX_BLOCK: Record<BlockGfx, 'sprite' | 'charset' | 'bitmap' | 'screen'> = { sprite: 'sprite', char: 'charset', bitmap: 'bitmap', screen: 'screen' };

/* ---- the blocks in the sources ---- */

/** a script block in a source: its lines (from 1), the script it calls, the values it gives the script's inputs (as
 *  written), the labels its outputs get */
export interface AsmScriptBlock {
  file: string;
  /** the line of its `@script` */
  line: number;
  script: string;
  /** (with scripts in series: the first script's) */
  ins: { name: string; value: string; line: number }[];
  /** the scripts that run after the first, in the order they run (its `@then` lines; none: the block calls one script) */
  then: AsmScriptStep[];
  /** (with scripts in series: the last script's) */
  outs: { name: string; label: string; line: number }[];
  /** its `@generated` line and the sums it keeps (of the lines written, of the script and inputs); null: not run yet */
  made: { line: number; body: string | null; inputs: string | null } | null;
  /** the last line of its head (its @script, @in and @out lines) */
  head: number;
  /** the line of its `@endscript` (null: it has none) */
  end: number | null;
  /** the last line that is the block's: its `@endscript`, without one its `@generated` or its head's last */
  last: number;
  /** it has lines before its `@endscript` that no `@generated` says Mimir wrote */
  loose: boolean;
}

/** a script that runs after another in a block (its `@then` line): the values the block gives its inputs, as written,
 *  and the inputs that take theirs from the scripts before it (`from`: the name of an output of theirs, or of an input) */
export interface AsmScriptStep {
  script: string;
  line: number;
  ins: { name: string; value: string; line: number }[];
  takes: { name: string; from: string; line: number }[];
}

const C = String.raw`^\s*(?:\/\/|;)\s*`;
const SCRIPT = new RegExp(`${C}@script\\b[ \\t]*(.*)$`), ENDS = new RegExp(`${C}@endscript\\b`);
const THEN = new RegExp(`${C}@then\\b[ \\t]*(.*)$`);
const IN = new RegExp(`${C}@in\\b[ \\t]*(.*)$`), OUT = new RegExp(`${C}@out\\b[ \\t]*(.*)$`), GEN = new RegExp(`${C}@generated\\b[ \\t]*([0-9a-f]{8})?[ \\t]*([0-9a-f]{8})?`);
const NOTE = /^\s*(?:(?:\/\/|;).*)?$/;
/** the marks of the blocks' lines (asm-blocks.ts has `@block` and `@end`): a table ends before one */
const ANY_MARK = new RegExp(`${C}@(?:block|end|script|then|endscript|generated)\\b`);

/** The script blocks in the sources, and what in their lines is not understood (said on its line). */
export function asmScriptBlocks(files: readonly { path: string; text: string }[]): { blocks: AsmScriptBlock[]; warnings: AsmProblem[] } {
  const blocks: AsmScriptBlock[] = [], warnings: AsmProblem[] = [];
  for (const f of files) {
    if (!f.text.includes('@script')) continue;
    const lines = f.text.split(/\r?\n/);
    let open: AsmScriptBlock | null = null;
    const close = (end: number | null) => { const b = open!; b.end = end; b.last = end ?? b.made?.line ?? b.head; blocks.push(b); open = null; };
    const warn = (line: number, msg: string) => warnings.push({ file: f.path, line, msg });
    lines.forEach((t, k) => {
      const n = k + 1, s = SCRIPT.exec(t);
      if (s) {
        if (open) { warn(n, `a @script before the @endscript of the one on line ${(open as AsmScriptBlock).line}: that one has no end`); close(null); }
        const name = s[1].trim().replace(/^"(.*)"$/, '$1').trim();
        if (!name) warn(n, '@script: the name of the script is wanted (// @script sine_table)');
        open = { file: f.path, line: n, script: name, ins: [], then: [], outs: [], made: null, head: n, end: null, last: n, loose: false };
        return;
      }
      const th = THEN.exec(t);
      if (th) {
        if (!open) { warn(n, '@then outside a script block (a // @script line starts one)'); return; }
        const b = open as AsmScriptBlock;
        if (b.made) { warn(n, '@then after the block\'s @generated line: it is not read (the block\'s scripts are above that line)'); return; }
        const name = th[1].trim().replace(/^"(.*)"$/, '$1').trim();
        if (!name) warn(n, '@then: the name of the script that runs next is wanted (// @then anim_rotate)');
        b.then.push({ script: name, line: n, ins: [], takes: [] });
        b.head = n;
        return;
      }
      if (ENDS.test(t)) { if (open) close(n); else warn(n, '@endscript without a @script before it'); return; }
      const i = IN.exec(t), o = i ? null : OUT.exec(t), g = i || o ? null : GEN.exec(t);
      if (!open) { if (i || o || g) warn(n, `@${i ? 'in' : o ? 'out' : 'generated'} outside a script block (a // @script line starts one)`); return; }
      const b = open as AsmScriptBlock;
      if (b.made) { if (i || o) warn(n, `@${i ? 'in' : 'out'} after the block's @generated line: it is not read (the block's values are above that line)`); return; }
      if (i) {
        // (after a @then the inputs are that script's; one with an arrow takes what a script before it gave)
        const step = b.then.length ? b.then[b.then.length - 1] : null, ins = step ? step.ins : b.ins;
        const twice = (name: string) => ins.some(x => x.name === name) || !!step?.takes.some(x => x.name === name);
        const m = /^([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(i[1]), a = m ? null : /^([A-Za-z_]\w*)\s*<-\s*(.*?)\s*$/.exec(i[1]);
        if (a) {
          if (!step) warn(n, `@in ${a[1]} <- …: the first script has no script before it to take a value from (an arrow is for the inputs after a @then line)`);
          else if (!/^[A-Za-z_]\w*$/.test(a[2])) warn(n, '@in: write @in name <- output, the name of an output of a script before it');
          else if (twice(a[1])) warn(n, `@in: ${a[1]} is given twice: the first one counts`);
          else step.takes.push({ name: a[1], from: a[2], line: n });
        } else if (!m || !m[2]) warn(n, step ? '@in: write @in name = value, or @in name <- output to take what a script before it gave' : '@in: write @in name = value');
        else if (twice(m[1])) warn(n, `@in: ${m[1]} is given twice: the first one counts`);
        else ins.push({ name: m[1], value: m[2], line: n });
        b.head = n;
      } else if (o) {
        const m = /^([A-Za-z_]\w*)\s*(?:=\s*([A-Za-z_]\w*))?\s*$/.exec(o[1]);
        if (!m) warn(n, '@out: write @out name = label');
        else if (b.outs.some(x => x.name === m[1])) warn(n, `@out: ${m[1]} is there twice: the first one counts`);
        else b.outs.push({ name: m[1], label: m[2] ?? m[1], line: n });
        b.head = n;
      } else if (g) b.made = { line: n, body: g[1] ?? null, inputs: g[2] ?? null };
      else if (!NOTE.test(t)) b.loose = true;
    });
    if (open) { warn((open as AsmScriptBlock).line, 'a @script without an @endscript: the block has no end'); close(null); }
  }
  return { blocks, warnings };
}

/** the script block a line of a file is in (its head and its lines), or null */
export const asmScriptBlockAt = (blocks: readonly AsmScriptBlock[], file: string, line: number): AsmScriptBlock | null =>
  blocks.find(b => b.file === file && line >= b.line && line <= b.last) ?? null;

/** A line of code outside a script block that names one of its names */
export interface ScriptBlockRef {
  file: string; line: number; col: number; name: string;
  /** the line, as it is written (its white space at the start left out) */
  text: string;
}
/** What taking a script block out of the source takes away and who will miss it (the Assembler's Delete…, spec 10.7) */
export interface ScriptBlockRemoval {
  /** the names the block's lines define (its tables' labels, its constants), else, before it has been run, its outputs' */
  names: string[];
  /** the places outside the block that name one of them, file by file, line by line */
  refs: ScriptBlockRef[];
  /** the lines taken away, `from` its `@script` `to` its last, and the empty line after it when one is before it too */
  from: number; to: number;
}

/**
 * What a script block's removal takes away (its lines, from its `@script` to its `@endscript`) and every place in the
 * sources that names what its lines define: code (asmNames: an instruction, a directive, an expression). Comments are
 * not counted, other script blocks' `@in` lines neither (the user: "Känns onödigt"), nor the block's own lines.
 */
export const scriptBlockRemoval = (files: readonly { path: string; text: string }[], lang: ScriptLang, b: AsmScriptBlock): ScriptBlockRemoval =>
  linesRemoval(files, lang, b.file, b.line, b.last, b.outs.map(o => o.label).filter(Boolean));

/** what taking lines `from` to `last` of a file away takes with it (a script block's, a marked block's: asm-block-edit);
 *  `labels`: the names that count when the lines define none */
export function linesRemoval(files: readonly { path: string; text: string }[], lang: ScriptLang, file: string, from: number, last: number, labels: readonly string[]): ScriptBlockRemoval {
  const linesOf = (text: string) => text.split('\n').map(l => l.replace(/\r$/, ''));
  const own = linesOf(files.find(f => f.path === file)?.text ?? '');
  const defs = asmNames(own.slice(from - 1, last).join('\n'), lang).filter(n => n.def).map(n => n.name);
  const names = [...new Set(defs.length ? defs : labels)];
  const want = new Set(names), mine = (f: string, line: number) => f === file && line >= from && line <= last;
  const refs: ScriptBlockRef[] = [];
  for (const f of files) {
    if (!ASM_SOURCE.test(f.path)) continue;
    const ls = linesOf(f.text);
    for (const n of asmNames(f.text, lang)) if (want.has(n.name) && !n.def && !mine(f.path, n.line)) refs.push({ file: f.path, line: n.line, col: n.col, name: n.name, text: (ls[n.line - 1] ?? '').trim() });
  }
  refs.sort((x, y) => (x.file === y.file ? x.line - y.line || x.col - y.col : x.file < y.file ? -1 : 1));
  // (an empty line after it goes with it when it stands between two: the code round it closes up as it was)
  let to = last;
  if (own[to] != null && !own[to].trim() && (from === 1 || !own[from - 2]?.trim())) to++;
  return { names, refs, from, to };
}

/** FNV-1a of a text, as eight hex digits */
function sum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
/** the sum of the lines Mimir wrote in a block (the white space outside its texts does not count: lines laid out anew,
 *  by format assist say, are the same lines) */
const bodySum = (lines: readonly string[]): string => sum(lines.map(l => l.replace(/"[^"]*"|\s+/g, m => (m[0] === '"' ? m : ''))).join('\n'));
/** the lines of a block between its `@generated` (or its head) and its `@endscript` */
const bodyOf = (text: string, b: AsmScriptBlock): string[] => text.split(/\r?\n/).slice(b.made?.line ?? b.head, (b.end ?? b.last + 1) - 1);

/** whether a block's lines are others than Mimir wrote: changed by hand since, or never the script's */
export const scriptBlockEdited = (text: string, b: AsmScriptBlock): boolean => b.loose || (b.made ? b.made.body !== bodySum(bodyOf(text, b)) : bodyOf(text, b).some(l => l.trim() !== ''));

/* ---- the tables the editor folds ---- */

/** a table a script block's run wrote: its label, the line of the label and the last line under it (from 1); `colours`:
 *  its mark says it is colours (the editor draws them as a picture, when it draws pictures) */
export interface ScriptBlockTable { label: string; line: number; end: number; colours?: boolean }
/** the marks of the blocks whose lines are .byte or .word (graphics are pictures in the editor, texts .text lines) */
const TABLE_MARK = new RegExp(`${C}@block[ \\t]+(?:data|table|words|music|fill)\\b`);
/** a mark's word that says its bytes are colours (`@block table colours=14`) */
const COLOURS_MARK = /@block[ \t]+\w+[^\n]*?[ \t,]colou?rs?(?:=\d+)?(?:[\s,]|$)/i;
/** a label alone on its line, at its start (`sine:`, 64tass `sine`), a comment after it or none */
const LABEL_ALONE = /^([A-Za-z_][\w.]*):?\s*(?:(?:\/\/|;).*)?$/;
const VALUES = /^\s+\.(?:byte|word)\b/i;

/** The tables in the script blocks of a source that the editor folds (spec 10.7, *Tabellerna hopfällda*): an output
 *  written as lines of .byte or .word, between its `@block data`, `table`, `words`, `music` or `fill` and its `@end`, a table under each
 *  label at the start of a line (low and high bytes are two), when more than one line of values is under it and the
 *  lines under it are indented (as Mimir writes them: the editor folds the lines indented under a line, so its fold
 *  starts at the label). Blocks not run yet have none. */
export function scriptBlockTables(text: string): ScriptBlockTable[] {
  const out: ScriptBlockTable[] = [];
  const blocks = asmScriptBlocks([{ path: '', text }]).blocks.filter(b => b.made && b.end != null);
  if (!blocks.length) return out;
  const lines = text.split(/\r?\n/);
  for (const b of blocks) {
    let inTable = false, colours = false, cur: (ScriptBlockTable & { values: number; ok: boolean }) | null = null;
    const close = () => { if (cur && cur.ok && cur.values > 1) out.push({ label: cur.label, line: cur.line, end: cur.end, ...(colours ? { colours } : {}) }); cur = null; };
    for (let n = b.made!.line + 1; n < b.end!; n++) {
      const l = lines[n - 1];
      if (TABLE_MARK.test(l)) { close(); inTable = true; colours = COLOURS_MARK.test(l); continue; }
      if (ANY_MARK.test(l)) { close(); inTable = false; continue; }
      if (!inTable) continue;
      const lab = LABEL_ALONE.exec(l);
      if (lab) { close(); cur = { label: lab[1], line: n, end: n, values: 0, ok: true }; continue; }
      if (!cur || !l.trim()) continue;
      // (a line at the start of its own is not under the label: the editor's fold ends before it)
      if (!/^\s/.test(l)) { cur.ok = false; continue; }
      cur.end = n;
      if (VALUES.test(l)) cur.values++;
    }
    close();
  }
  return out;
}

/* ---- the program a block reads: its names and its tables ---- */

/** the sources and the program they make, as the blocks read them (made once for a check) */
export interface BlockWorld {
  lang: ScriptLang;
  files: readonly { path: string; text: string }[];
  /** the last check (null: none yet); its names and bytes are read also when it has problems */
  check: AsmCheck | null;
  names: ReadonlyMap<string, number>;
  /** the names the sources define (labels, constants, macros), each with the lines that define it */
  defs: ReadonlyMap<string, { file: string; line: number }[]>;
  /** the address after the last byte of the table at `at` (`at` itself: no table starts there) */
  end(at: number): number;
  /** the file and line a byte is written by */
  where(a: number): { file: string; line: number } | null;
  /** the rules an output that is code is laid out by (the user's, for format assist; none: Mimir's own) */
  format?: AsmFormatRules;
}

export function blockWorld(check: AsmCheck | null, files: readonly { path: string; text: string }[], lang: ScriptLang, format?: AsmFormatRules): BlockWorld {
  const sources = files.filter(f => ASM_SOURCE.test(f.path));
  const defs = new Map<string, { file: string; line: number }[]>(), labelNames = new Set<string>();
  const marks = new Map<string, number[]>();
  for (const f of sources) {
    for (const n of asmNames(f.text, lang)) if (n.def) {
      let l = defs.get(n.name);
      if (!l) defs.set(n.name, l = []);
      l.push({ file: f.path, line: n.line });
      if (n.how === 'label') labelNames.add(n.name);
    }
    if (f.text.includes('@')) { const at: number[] = []; f.text.split(/\r?\n/).forEach((t, k) => { if (ANY_MARK.test(t)) at.push(k + 1); }); if (at.length) marks.set(f.path, at); }
  }
  const names = check?.names ?? new Map<string, number>();
  // where a label is: a table ends before the next one
  const labelAt = new Uint8Array(0x10000);
  if (check) for (const [n, v] of names) if (v >= 0 && v < 0x10000 && check.asm.written[v] && labelNames.has(n.slice(n.lastIndexOf('.') + 1))) labelAt[v] = 1;
  const where = (a: number) => { if (!check) return null; const f = check.fileOf[a & 0xffff], line = check.asm.lines[a & 0xffff]; return f && line ? { file: check.files[f - 1], line } : null; };
  return {
    lang, files: sources, check, names, defs, where, ...(format ? { format } : {}),
    end(at) {
      if (!check || at < 0 || at > 0xffff) return at;
      const { written, lines, ops } = check.asm, f = check.fileOf[at], l0 = lines[at];
      if (!written[at] || ops[at]) return at;
      const stop = (marks.get(check.files[f - 1] ?? '') ?? []).find(m => m > l0) ?? Infinity;
      let a = at + 1;
      while (a < 0x10000 && written[a] && check.fileOf[a] === f && !ops[a] && !labelAt[a] && lines[a] >= l0 && lines[a] < stop) a++;
      return a;
    },
  };
}

/* ---- a block's job: what it is to do, its inputs read, its lines written ---- */

/** a script as a block calls it */
export interface BlockScript { name: string; source: string; code?: ScriptCode | null }

/** a script that runs after another in a block's job (spec 10.7, Skript i serie): the values the block gives its
 *  inputs, as written, and the inputs that take theirs from the scripts before it (`takes`: an input's name and the
 *  name of an output of theirs, or of an input of theirs). `missing`: no script of its name was found */
export interface BlockStep { script: BlockScript; ins: Readonly<Record<string, string>>; takes: Readonly<Record<string, string>>; missing?: boolean }
/** what an input of a script in a series takes from the scripts before it: `from` the name of an output of the script
 *  `step` (0: the first), or, `input`, of an input of it (the value it was given) */
export interface BlockTake { name: string; from: string; step: number; input: boolean }
/** a script after the first of a block's job, read: what it declares, the inputs the block gives a value (what it takes
 *  from the scripts before it is known when they have run), and what it takes */
export interface BlockStepPrepared { script: BlockScript; spec: ScriptBlockSpec; inputs: Record<string, unknown>; info: BlockInputInfo[]; takes: BlockTake[] }
/** the script a run is of, when a block's scripts run: which it is (`index` of `of`, from 0) and the outputs it is to
 *  make (block.writes): those the block writes, of the last; those a script after it takes, of the others */
export interface BlockRunStep { script: BlockScript; index: number; of: number; outputs: readonly string[] }

export interface ScriptBlockJob {
  world: BlockWorld;
  /** the source the block is in, and its text */
  file: string;
  text: string;
  /** the block as the source has it (null: a new one, put before line `at`) */
  block: AsmScriptBlock | null;
  at?: number;
  script: BlockScript;
  /** the inputs' values as written (an input left out takes its declaration's), and the outputs' labels (an output
   *  left out is not written) */
  ins: Readonly<Record<string, string>>;
  outs: Readonly<Record<string, string>>;
  /** the scripts that run after `script`, in order (none: the block calls one script). `ins` are then the first
   *  script's inputs, `outs` the last one's outputs */
  then?: readonly BlockStep[];
  /** the marks the outputs' blocks have, by the output's name: what is after `@block` (music init=$1000 play=$1003).
   *  Missing: those the block's lines have now (scriptBlockMarks) */
  marks?: Readonly<Record<string, string>>;
}

/** an input as a block has it: what was written for it, its value (and that in a few words), the table it was read
 *  from, or what is wrong with it */
export interface BlockInputInfo { name: string; type: string; comment: string; text: string; given: boolean; value?: unknown; shown?: string;
  /** the values its field offers as a list (a bool's two, the ones its type names), the one of them `text` is, and
   *  the script's own value as the list says it (over, for a declaration's "over") */
  choices?: BlockChoice[]; choice?: string; own?: string;
  /** a number that was worked out (255+23*2, STEPS*2) or is a name's: what it comes to, in decimal */
  calc?: string; from?: { label: string; at: number; bytes: number }; problem?: string;
  /** an input of a script in a series that takes its value from a script before it (`text` is the name it takes):
   *  that script, and whether the name is an input of it (as it was given), not an output */
  takes?: { from: string; script: string; step: number; input?: boolean } }
export interface ScriptBlockPrepared {
  spec: ScriptBlockSpec;
  /** the inputs' values, as the script is given them */
  inputs: Record<string, unknown>;
  info: BlockInputInfo[];
  /** what keeps the block from running: nothing is run while there is any */
  problems: string[];
  /** the sum of the script and the inputs, which the block's `@generated` line keeps */
  sum: string;
  /** where the block is and how many bytes it can be there (scriptBlockRun: for a script that reads block.room) */
  room?: BlockRoom | null;
  /** the scripts after the first, read (none: the block calls one script): `spec`, `inputs` and `info` are then the
   *  first script's, and the outputs the block writes the last one's */
  then?: BlockStepPrepared[];
}

/** what the last script of a block's job declares: its outputs are the ones the block writes */
export const scriptBlockOutSpec = (prep: Pick<ScriptBlockPrepared, 'spec' | 'then'>): ScriptBlockSpec => (prep.then?.length ? prep.then[prep.then.length - 1].spec : prep.spec);

/** What an input of a script can take from the scripts before it in a block (`before`: what each declares, the first
 *  first): each name once, as `@in name <- from` reads it: an output of the nearest script before that gives one of
 *  that name, else an input of the nearest that has one, when the input's type can be given a value of its type. */
export function blockChainSources(before: readonly ScriptBlockSpec[], port: BlockPort): (BlockTake & { port: BlockPort })[] {
  const out: (BlockTake & { port: BlockPort })[] = [], seen = new Set<string>();
  for (const input of [false, true]) for (let j = before.length - 1; j >= 0; j--) for (const p of input ? before[j].inputs : before[j].outputs) {
    if (seen.has(p.name)) continue;
    seen.add(p.name);
    if (blockTypeTakes(port.type, p.type)) out.push({ name: port.name, from: p.name, step: j, input, port: p });
  }
  return out;
}
/** whether a script takes in something the scripts of a series give (a table of words is no text) */
export const blockTakesFrom = (before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec): boolean => spec.inputs.some(p => blockChainSources(before, p).some(c => !c.input));

/**
 * What a script put after others in a block takes from them, when nothing says (the script is added to the series):
 * an input gets the output of the same name; an input that is more than a number (graphics, a series, a text, a record)
 * the first output of the script just before it that it can be given, each output once; and an input the output of none
 * the input of the same name and type of a script before, as that one was given (frames, cols and rows go on). An
 * input the block gives a value (`given`) keeps it. The input's name → the name it takes.
 */
export function blockChainTakes(before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec, given: Readonly<Record<string, string>> = {}): Record<string, string> {
  const takes: Record<string, string> = {}, used = new Set<string>();
  const free = (p: BlockPort) => !(p.name in takes) && !(given[p.name] ?? '').trim();
  const take = (p: BlockPort, c: BlockTake | undefined) => { if (c) { takes[p.name] = c.from; if (!c.input) used.add(c.from); } };
  for (const p of spec.inputs) if (free(p)) take(p, blockChainSources(before, p).find(c => !c.input && c.from === p.name));
  for (const p of spec.inputs) if (free(p) && p.type.kind !== 'num') take(p, blockChainSources(before, p).find(c => !c.input && c.step === before.length - 1 && !used.has(c.from)));
  // (a number of the same name follows through the series: frames, cols, rows, multicolor. A text or a series does
  // not: what one script is told, such as how it joins, is not what the next is)
  for (const p of spec.inputs) if (free(p) && p.type.kind === 'num') take(p, blockChainSources(before, p).find(c => c.input && c.from === p.name && blockTypeBase(c.port.type) === blockTypeBase(p.type)));
  return Object.fromEntries(spec.inputs.filter(p => p.name in takes).map(p => [p.name, takes[p.name]]));
}

/**
 * A script was put into a series between two others (spec 10.7, Ett skript mellan två): what the one after it takes
 * now. `before`: what the scripts before that one declare, the new script last; `takes`: what it took. Its inputs
 * that are more than a number and took an output go on with what the new script gives: one that took a name the new
 * script gives too follows by itself (an arrow finds the nearest script that gives the name); another takes the new
 * script's first output it can be given, each output once; and one the new script gives nothing for keeps what it
 * took, from the scripts further back. Numbers, and inputs that took an input as it was given, stay as they were.
 */
export function blockChainRetake(before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec, takes: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = { ...takes }, used = new Set<string>(), last = before.length - 1;
  const data = spec.inputs.filter(p => takes[p.name] != null && p.type.kind !== 'num');
  const rest: BlockPort[] = [];
  for (const p of data) {
    const now = blockChainSources(before, p).find(c => c.from === takes[p.name]);
    if (now?.input) continue;
    if (now && now.step === last) used.add(now.from); else rest.push(p);
  }
  for (const p of rest) {
    const c = blockChainSources(before, p).find(x => !x.input && x.step === last && !used.has(x.from));
    if (c) { out[p.name] = c.from; used.add(c.from); }
  }
  return out;
}

/** Whether a script put between two others gives the one after it something to go on with: an output that one of
 *  that script's inputs that are more than a number can be given (what it makes would be left out otherwise). */
export const blockChainFeeds = (spec: ScriptBlockSpec, next: ScriptBlockSpec): boolean =>
  next.inputs.some(p => p.type.kind !== 'num' && blockChainSources([spec], p).some(c => !c.input));

/** A script put after others has an input multicolor (a bool) that nothing gives, and what it takes (`takes`: its
 *  input's name → the name it takes) is graphics that are multicolour by their type (bitmap multicolor): the input is
 *  to be true, so that what it makes of them is drawn as they were. */
export function blockChainMulticolor(before: readonly ScriptBlockSpec[], spec: ScriptBlockSpec, takes: Readonly<Record<string, string>>, given: Readonly<Record<string, string>> = {}): boolean {
  const mc = spec.inputs.find(p => p.name === 'multicolor' && p.type.kind === 'num' && p.type.of === 'bool');
  if (!mc || mc.name in takes || (given[mc.name] ?? '').trim()) return false;
  return spec.inputs.some(p => {
    const t = takes[p.name] == null ? null : blockChainSources(before, p).find(c => c.from === takes[p.name])?.port.type;
    const g = t?.kind === 'gfx' ? t : t?.kind === 'list' && t.of.kind === 'gfx' ? t.of : null;
    return g?.mc === true;
  });
}

/** a table of the source named where a series, a record or a text is wanted: `label`, `label+4`, `label[16]` */
function tableRef(raw: string, names: ReadonlyMap<string, number>, lohi = false): { label: string; at: number; count: number | null } {
  let rest = raw.trim(), count: number | null = null;
  if (rest.endsWith(']')) {
    const open = rest.lastIndexOf('[');
    if (open < 0) throw new BlockError(`"${raw}" has a ] without its [`);
    const n = blockNumber(rest.slice(open + 1, -1), names);
    if (!Number.isInteger(n) || n < 0 || n > 0x10000) throw new BlockError(`${rest.slice(open)}: so many values are a whole number, 0 to 65536`);
    count = n; rest = rest.slice(0, open).trim();
  }
  const m = /^([A-Za-z_][\w.]*)\s*(.*)$/.exec(rest);
  if (!m) throw new BlockError(`"${raw}" is no table of the source: its label (ramp, ramp+4, ramp[16]), or the values written out: [1, 2, 3]`);
  // (a series that is lohi is two tables, label_lo and label_hi: the label itself need not be one)
  if (lohi && !m[2] && !names.has(m[1])) return { label: m[1], at: 0, count };
  const base = names.get(m[1]);
  if (base == null) throw new BlockError(`"${m[1]}" is no label of the program`);
  // (what follows the label is added to or taken from its address: ramp+4, ramp + 2*8, ramp-(1+1))
  if (m[2] && !/^[-+]/.test(m[2])) throw new BlockError(`"${rest}" is no table of the source: after its label a + or a - and how many bytes on (${m[1]}+4)`);
  const off = m[2] ? blockNumber(`0 ${m[2]}`, names) : 0;
  const at = base + off;
  if (!Number.isInteger(at) || at < 0 || at > 0xffff) throw new BlockError(`${rest} is no address ($${Number.isFinite(at) ? Math.trunc(at).toString(16) : '?'})`);
  return { label: m[1], at, count };
}

/** Read a block's inputs: each one's value from what the block writes for it (a number, a name, a table of the source,
 *  values written out), checked against its type. Nothing is run. */
export function scriptBlockPrepare(job: ScriptBlockJob): ScriptBlockPrepared {
  const { world: W, script, block } = job, spec = scriptBlockSpec(script.source, script.code), steps = job.then ?? [];
  const problems: string[] = [];
  const declared = (sc: BlockScript, sp: ScriptBlockSpec) => { for (const p of sp.problems) problems.push(`the script "${sc.name}", line ${p.line}: ${p.msg}`); };
  declared(script, spec);
  // the block's own lines: no input reads what they write
  const own = block ? { file: block.file, from: block.line, to: block.last } : null;
  const byte = (a: number): number => {
    const c = W.check;
    if (!c || a < 0 || a > 0xffff || !c.asm.written[a]) throw new BlockError(`$${h4(a & 0xffff)} is no byte of the program`);
    if (own) { const l = W.where(a); if (l && l.file === own.file && l.line >= own.from && l.line <= own.to) throw new BlockError(`the byte at $${h4(a)} is written by the block itself (line ${l.line}): an input cannot be what the block makes`); }
    return c.asm.mem[a];
  };
  /** a script's inputs read: `ins` what the block writes for them, `taken` those that take what a script before it
   *  gave (not read here: they are known when that one has run); `who`: the script, said with what is wrong when the
   *  block has more than one */
  const read = (spec: ScriptBlockSpec, ins: Readonly<Record<string, string>>, taken: ReadonlyMap<string, NonNullable<BlockInputInfo['takes']>>, who: string): { inputs: Record<string, unknown>; info: BlockInputInfo[] } => {
  const inputs: Record<string, unknown> = {}, info: BlockInputInfo[] = [];
  for (const k of Object.keys(ins)) if (!spec.inputs.some(p => p.name === k)) problems.push(`the script${who && ` ${who}`} has no input "${k}"${spec.inputs.length ? ` (it has ${spec.inputs.map(p => p.name).join(', ')})` : ''}`);
  const one = (p: BlockPort): void => {
    const from = taken.get(p.name);
    if (from) { info.push({ name: p.name, type: p.typeText, comment: p.comment, text: from.from, given: true, takes: from }); return; }
    const given = Object.prototype.hasOwnProperty.call(ins, p.name) && ins[p.name].trim() !== '';
    const text = given ? ins[p.name].trim() : p.default ?? '';
    const row: BlockInputInfo = { name: p.name, type: p.typeText, comment: p.comment, text, given };
    const choices = blockChoices(p.type), choice = blockChoiceOf(p.type, text);
    if (choices) { row.choices = choices; row.own = blockChoiceOf(p.type, p.default ?? '')?.label ?? p.default ?? ''; }
    if (choice) row.choice = choice.value;
    info.push(row);
    try {
      if (!text) throw new BlockError('it has no value (the script gives it none either)');
      const w = parseBlockWritten(text), t = p.type;
      let v: unknown;
      if ('raw' in w && t.kind !== 'num') {
        if (!W.check) throw new BlockError('the program has not been assembled yet: a table of it cannot be read');
        const ref = tableRef(w.raw, W.names, t.kind === 'list' && !!t.lohi);
        if (t.kind === 'list' && t.lohi) {
          // two tables: the label's _lo and its _hi, as long as each other
          const lo = W.names.get(`${ref.label}_lo`), hi = W.names.get(`${ref.label}_hi`);
          if (lo == null || hi == null) throw new BlockError(`a series that is lohi is read from two tables: ${ref.label}_lo and ${ref.label}_hi, and the program has ${lo == null && hi == null ? 'neither' : lo == null ? `no ${ref.label}_lo` : `no ${ref.label}_hi`}`);
          const typeN = typeof t.count === 'number' ? t.count : typeof t.count === 'string' ? (inputs[t.count] as number) : null;
          const n = ref.count ?? typeN ?? W.end(lo) - lo;
          if (ref.count == null && (W.end(lo) - lo < n || W.end(hi) - hi < n)) throw new BlockError(`${ref.label}_lo has ${W.end(lo) - lo} bytes and ${ref.label}_hi ${W.end(hi) - hi}: ${n} of each are wanted`);
          if (ref.count == null && typeN == null && W.end(hi) - hi !== n) throw new BlockError(`${ref.label}_lo has ${n} bytes and ${ref.label}_hi ${W.end(hi) - hi}: two tables of one length are wanted`);
          const signed = t.of.kind === 'num' && t.of.of === 'sword';
          v = Array.from({ length: n }, (_, k) => { const x = byte(lo + k) | (byte(hi + k) << 8); return signed ? (x << 16) >> 16 : x; });
          row.from = { label: `${ref.label}_lo, ${ref.label}_hi`, at: lo, bytes: n * 2 };
        } else if (ref.count != null) {
          if (t.kind !== 'list') throw new BlockError(`${w.raw}: so many values are for a series, and ${p.name} is ${t.kind === 'text' ? 'a text' : 'a record'}`);
          const r = blockRead({ ...t, count: ref.count }, byte, ref.at, null, inputs);
          v = r.value; row.from = { label: ref.label, at: ref.at, bytes: r.next - ref.at };
        } else {
          const end = W.end(ref.at);
          if (end === ref.at) throw new BlockError(W.check.asm.written[ref.at] ? `${ref.label} is code, not a table: ${ref.label}[16] reads 16 values from it all the same` : `${ref.label} ($${h4(ref.at)}) is no byte of the program`);
          let r: ReturnType<typeof blockRead>;
          try { r = blockRead(t, byte, ref.at, end, inputs); }
          catch (e) { throw e instanceof BlockError && t.kind === 'list' && /goes past the end/.test(e.message) ? new BlockError(`${e.message}: the table ${ref.label} has ${end - ref.at} bytes (to the next label, the end of its block or the first instruction); ${ref.label}[n] reads n values on past that`) : e; }
          v = r.value; row.from = { label: ref.label, at: ref.at, bytes: r.next - ref.at };
        }
      } else v = blockFromWritten(t, w, W.names);
      const value = blockValue(t, v, p.name, inputs);
      inputs[p.name] = value; row.value = value; row.shown = blockValueText(t, value);
      // (a number that is worked out, or a name: what it comes to, in decimal)
      if (t.kind === 'num' && t.of !== 'bool' && !/^(\$[0-9a-f]+|0x[0-9a-f]+|%[01]+|\d+(\.\d+)?)$/i.test(text)) row.calc = String(Number.isInteger(value as number) ? value : Number((value as number).toFixed(6)));
    } catch (e) {
      if (!(e instanceof BlockError)) throw e;
      row.problem = e.message.startsWith(`${p.name}:`) || e.message.startsWith(`${p.name}[`) || e.message.startsWith(`${p.name}.`) ? e.message : `${p.name}: ${e.message}`;
      problems.push(`the input ${row.problem}${who && ` (the script ${who})`}`);
    }
  };
  // (the numbers first: a series' count may be one of them; shown in the order they are declared)
  for (const p of spec.inputs) if (p.type.kind === 'num') one(p);
  for (const p of spec.inputs) if (p.type.kind !== 'num') one(p);
  info.sort((a, b) => spec.inputs.findIndex(p => p.name === a.name) - spec.inputs.findIndex(p => p.name === b.name));
  return { inputs, info };
  };
  const quoted = (sc: BlockScript) => `"${sc.name}"`;
  const { inputs, info } = read(spec, job.ins, new Map(), steps.length ? quoted(script) : '');

  // the scripts after it, in series: what each takes from the ones before it, and the inputs the block gives a value
  const then: BlockStepPrepared[] = [], before: { script: BlockScript; spec: ScriptBlockSpec }[] = [{ script, spec }];
  const cm = langIs(W.lang) === '64tass' ? ';' : '//';
  for (const st of steps) {
    const sp: ScriptBlockSpec = st.missing ? { about: '', inputs: [], outputs: [], problems: [] } : scriptBlockSpec(st.script.source, st.script.code), who = `the script ${quoted(st.script)}`;
    const takes: BlockTake[] = [], taken = new Map<string, NonNullable<BlockInputInfo['takes']>>();
    if (st.missing) problems.push(`no script is called "${st.script.name}" (JavaScript or Python, in the project or the library): the block's ${cm} @then line names it`);
    else {
      declared(st.script, sp);
      const prev = before[before.length - 1], specs = before.map(x => x.spec);
      for (const [name, from] of Object.entries(st.takes)) {
        const port = sp.inputs.find(p => p.name === name);
        if (!port) { problems.push(`${who} has no input "${name}"${sp.inputs.length ? ` (it has ${sp.inputs.map(p => p.name).join(', ')})` : ''}`); continue; }
        // (the nearest script before it that gives an output of the name; none: the nearest with an input of it)
        const c = blockChainSources(specs, port).find(x => x.from === from);
        const any = [false, true].flatMap(input => [...before].reverse().flatMap((x, j) => (input ? x.spec.inputs : x.spec.outputs).filter(p => p.name === from).map(p => ({ p, at: before.length - 1 - j }))))[0];
        if (!any) { problems.push(`the input ${name} of ${who} takes "${from}" from the scripts before it, and none of them gives an output of that name (${before.map(x => `${quoted(x.script)} gives ${x.spec.outputs.map(p => p.name).join(', ') || 'nothing'}`).join('; ')})`); continue; }
        if (!c) { problems.push(`the input ${name} of ${who} is ${port.typeText}, and "${from}" of the script ${quoted(before[any.at].script)} is ${any.p.typeText}: it cannot be given that`); continue; }
        takes.push({ name, from, step: c.step, input: c.input });
        taken.set(name, { from, script: before[c.step].script.name, step: c.step, ...(c.input ? { input: true } : {}) });
      }
      if (!takes.some(t => !t.input)) problems.push(`${who} takes nothing of what the scripts before it give: an arrow gives an input of it an output of theirs (${cm} @in ${sp.inputs.find(p => p.type.kind !== 'num')?.name ?? sp.inputs[0]?.name ?? 'source'} <- ${prev.spec.outputs[0]?.name ?? 'output'})`);
    }
    const r = st.missing ? { inputs: {}, info: [] } : read(sp, st.ins, taken, quoted(st.script));
    then.push({ script: st.script, spec: sp, inputs: r.inputs, info: r.info, takes });
    before.push({ script: st.script, spec: sp });
  }
  const last = before[before.length - 1], outSpec = last.spec;
  if (!outSpec.outputs.length && !(steps.length && steps[steps.length - 1].missing)) problems.push(`the script "${last.script.name}" declares no output: a line // @out name: type in its code says what it gives`);

  // the outputs' labels: ones the assemblers take, each once, free in the sources
  const outs = outSpec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  for (const k of Object.keys(job.outs)) if (!outSpec.outputs.some(p => p.name === k)) problems.push(`the script${steps.length ? ` ${quoted(last.script)}` : ''} has no output "${k}"${outSpec.outputs.length ? ` (it has ${outSpec.outputs.map(p => p.name).join(', ')})` : ''}`);
  if (outSpec.outputs.length && !outs.length) problems.push('no output is written: give one a label');
  const taken = new Set<string>();
  for (const p of outs) {
    const label = job.outs[p.name].trim();
    if (!label || asmLabel(label) !== label) { problems.push(`the output ${p.name}: "${label}" is no label (letters, digits and _, not a digit first or a mnemonic)`); continue; }
    for (const n of outputLabels(p.type, label)) {
      if (taken.has(n)) { problems.push(`the output ${p.name}: the label ${n} is another output's too`); continue; }
      taken.add(n);
      const d = (W.defs.get(n) ?? []).find(x => !(own && x.file === own.file && x.line >= own.from && x.line <= own.to));
      if (d) problems.push(`the output ${p.name}: the sources have the name ${n} already (${d.file} line ${d.line}). The block writes that ${p.type.kind === 'num' && p.type.of === 'number' ? 'constant' : 'label'} itself${p.type.kind === 'num' ? '' : p.type.kind === 'code' ? ', with its code under it' : ', with its table under it'}: give the output a name the sources do not have, or take that line away`);
    }
  }
  // (a block of one script sums as it always did: the scripts after it are added only when there are any)
  const key: unknown[] = [script.source, script.code ?? '', langIs(W.lang), spec.inputs.map(p => [p.name, inputs[p.name] ?? null]), outs.map(p => [p.name, job.outs[p.name].trim()])];
  if (then.length) key.push(then.map(x => [x.script.name, x.script.source, x.script.code ?? '', x.spec.inputs.map(p => { const t = x.takes.find(y => y.name === p.name); return [p.name, t ? { from: t.from, step: t.step, input: t.input } : x.inputs[p.name] ?? null]; })]));
  return { spec, inputs, info, problems, sum: sum(JSON.stringify(key)), ...(then.length ? { then } : {}) };
}

/** the names an output defines with its label: the label, or of a series that is lohi its two tables' */
const outputLabels = (t: BlockType, label: string): string[] => (t.kind === 'list' && t.lohi ? [`${label}_lo`, `${label}_hi`] : [label]);

/* ---- the lines of an output ---- */

const IN8 = '        ';
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const fmtNum = (t: Extract<BlockType, { kind: 'num' }>, v: unknown): string => {
  const two = t.of === 'word' || t.of === 'sword', u = (t.of === 'bool' ? (v ? 1 : 0) : (v as number)) & (two ? 0xffff : 0xff);
  return t.fmt === 'dec' ? String(u) : t.fmt === 'bin' ? `%${u.toString(2).padStart(two ? 16 : 8, '0')}` : `$${two ? h4(u) : h2(u)}`;
};

interface OutputText {
  lines: string[]; what: string; expect: { label: string; bytes: Uint8Array }[]; constant?: { label: string; value: number }; bytes: number;
  /** an output that is code: its lines as the script gave them (`lines` has them laid out), where the bytes the script
   *  gave are in each, and the names the script's lines define */
  code?: { raw: string[]; at: CodeBytesAt[]; rawAt: CodeBytesAt[]; names: string[] };
}

/** a mark's words a block keeps when a script writes its lines: the kinds a script's type does not say */
const KEPT_MARK = /^(music|data|table|words|fill|text|bytes|sid)\b/i;
/**
 * The marks the blocks a script block wrote have, by the output's name (the words after `@block`): a block of music
 * stays music with its init and play, a table a table, when its script gives its bytes again. A mark is the output's
 * whose label is among its lines or just above it; the only one of a block whose lines are still its own (it was given
 * the script just now, and has no label) is what its script gives.
 */
export function scriptBlockMarks(text: string, block: AsmScriptBlock, outs: Readonly<Record<string, string>>): Record<string, string> {
  const lines = text.split(/\r?\n/), marks: { words: string; labels: Set<string> }[] = [], out: Record<string, string> = {};
  const label = (l: string | undefined) => (l == null ? null : /^\s*([A-Za-z_]\w*):/.exec(l)?.[1] ?? /^([A-Za-z_]\w*)(?=\s|$)/.exec(l)?.[1] ?? null);
  let open: (typeof marks)[number] | null = null;
  for (let n = (block.made?.line ?? block.head) + 1; n < (block.end ?? block.last + 1); n++) {
    const l = lines[n - 1] ?? '', m = /^\s*(?:\/\/|;)\s*@block\b\s*(.*)$/.exec(l);
    if (m) {
      marks.push(open = { words: m[1].replace(/\s*(?:\/\/|;).*$/, '').trim(), labels: new Set() });
      const above = label(lines[n - 2]);
      if (above && LABEL_ALONE.test((lines[n - 2] ?? '').trim())) open.labels.add(above);
    } else if (/^\s*(?:\/\/|;)\s*@end\b/.test(l)) open = null;
    else if (open) { const x = label(l); if (x) open.labels.add(x); }
  }
  for (const [name, now] of Object.entries(outs)) {
    const was = block.outs.find(o => o.name === name)?.label;
    const m = marks.find(x => (was && x.labels.has(was)) || x.labels.has(now.trim()));
    if (m) out[name] = m.words;
  }
  if (!Object.keys(out).length && marks.length === 1) for (const name of Object.keys(outs)) out[name] = marks[0].words;
  return Object.fromEntries(Object.entries(out).filter(([, w]) => KEPT_MARK.test(w)));
}
/** the mark an output of numbers or records is written with: its block's own words, when its type says no kind itself
 *  (table, colours, low and high bytes) and the block is more than plain data that words are now written in */
function keptMark(t: BlockType, own: string, was: string | undefined): string {
  if (!was || (t.kind === 'list' && (t.table || t.colours || t.lohi))) return own;
  return /^(data|bytes)\b/i.test(was) && !/^data\b/.test(own) ? own : was;
}

/** An output's lines: a block of its kind with its label (a number: a constant), and the bytes its label is to have. */
/** how many numbers an output writes a line: its type's number, or the value of the input it names (1 to 64; none: 8) */
const linePer = (line: number | string | undefined, counts: Readonly<Record<string, unknown>>): number | null => {
  const v = lineCount(line, counts);
  return v == null ? null : Math.min(64, v);
};
/** how many a line says, as many as it is (colours: a row of a frame, `colours=100` though its lines have 64) */
const lineCount = (line: number | string | undefined, counts: Readonly<Record<string, unknown>>): number | null => {
  const v = typeof line === 'string' ? counts[line] : line;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.min(ASM_COLOURS_ROW_MAX, Math.floor(v))) : null;
};

function outputText(p: BlockPort, value: unknown, label: string, lang: ScriptLang, counts: Readonly<Record<string, unknown>>, encBefore: string, rules: AsmFormatRules, taken: (name: string) => boolean, was?: string): OutputText {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//', t = p.type;
  /** the block's lines with the mark it had */
  const marked = (ls: string[]) => ls.map((l, k) => { const m = k < 2 ? /^(\s*(?:\/\/|;) @block )(.*)$/.exec(l) : null; return m ? m[1] + keptMark(t, m[2], was) : l; });
  const said = oneLine(`${p.name}: ${p.typeText}${p.comment ? ` · ${p.comment}` : ''}`);
  const cmt = (line: string, note: string) => `${line.padEnd(Math.max(tass ? 40 : 48, line.length + 2))}${cm} ${note}`;
  const strip = (s: string) => s.replace(/\n$/, '').split('\n');
  if (t.kind === 'code') return codeText(p, value as BlockCode, label, lang, said, rules, taken);
  if (t.kind === 'num' && t.of === 'number') {
    const v = value as number, text = Number.isInteger(v) && v >= 0 && v <= 0xffff ? `$${v > 0xff ? h4(v) : h2(v)}` : String(v);
    return { lines: [cmt(tass ? `${label} = ${text}` : `.const ${label} = ${text}`, said)], what: `the constant ${label} = ${text}`, expect: [], constant: { label, value: v }, bytes: 0 };
  }
  const bytes = blockBytes(t, value, counts);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // graphics: a block of their kind, as Insert block writes one (a sprite's rows in binary, a char a line …)
  const gfx = t.kind === 'gfx' ? { g: t, n: 1 } : t.kind === 'list' && t.of.kind === 'gfx' ? { g: t.of, n: (value as unknown[]).length } : null;
  if (gfx) {
    // (graphics whose type says neither multicolor nor hires are multicolour when the script ran with its input
    // multicolor true: the ones it was given are, and what it makes of them is drawn as they were)
    const mc = gfx.g.mc ?? (BLOCK_GFX[gfx.g.of].pixels && counts.multicolor === true ? true : null);
    const kind = GFX_BLOCK[gfx.g.of], info = BLOCK_GFX[gfx.g.of], mcWord = mc == null ? '' : mc ? ' multicolor' : ' hires';
    const what = `${gfx.n === 1 && t.kind === 'gfx' ? `a ${info.one}` : plural(gfx.n, info.one)}${mc ? ', multicolour' : ''}, ${plural(bytes.length, 'byte')}`;
    if (!bytes.length) return { lines: [`${cm} @block ${kind}${mcWord}`, tass ? label : `${label}:`, `${IN8}${cm} ${said}: none`, `${cm} @end`], what: `no ${info.many}`, expect: [{ label, bytes }], bytes: 0 };
    const b = asmBlockText({ kind, lang, name: label, bytes, at: null, mc });
    const lines = strip(b.text);
    lines.splice(b.labelLine + 1, 0, `${IN8}${cm} ${said}`);
    return { lines, what, expect: [{ label, bytes }], bytes: bytes.length };
  }
  // texts: .text lines in their encoding, each with its end
  const texts = t.kind === 'text' ? [{ t, v: value as string }] : t.kind === 'list' && t.of.kind === 'text' ? (value as string[]).map(v => ({ t: t.of as Extract<BlockType, { kind: 'text' }>, v })) : null;
  if (texts) {
    const tt = texts.length ? texts[0].t : (t.kind === 'list' ? t.of : t) as Extract<BlockType, { kind: 'text' }>;
    const chars = texts.map(x => { const b = textBytes(x.v, tt.enc).bytes, n = typeof tt.length === 'number' ? tt.length : typeof tt.length === 'string' ? (counts[tt.length] as number) : null; if (n == null) return b; const o = new Uint8Array(n).fill(0x20); o.set(b.subarray(0, n)); return o; });
    if (!bytes.length) return { lines: [`${cm} @block text ${tt.enc}`, tass ? label : `${label}:`, `${IN8}${cm} ${said}: nothing`, `${cm} @end`], what: 'no text', expect: [{ label, bytes }], bytes: 0 };
    const b = asmBlockText({ kind: 'text', lang, name: label, bytes, at: null, enc: tt.enc, end: tt.end ?? 'none', texts: chars, encBefore });
    const lines = strip(b.text);
    lines.splice(b.labelLine + 1, 0, `${IN8}${cm} ${said}`);
    return { lines, what: `${plural(texts.length, 'text')}, ${plural(bytes.length, 'byte')}`, expect: [{ label, bytes }], bytes: bytes.length };
  }
  // numbers, alone or in a series: .byte or .word lines (words as lohi: two tables)
  const nums = t.kind === 'num' ? { of: t, list: [value] } : t.kind === 'list' && t.of.kind === 'num' ? { of: t.of, list: value as unknown[] } : null;
  if (nums && nums.list.length) {
    const two = nums.of.of === 'word' || nums.of.of === 'sword', lohi = t.kind === 'list' && !!t.lohi;
    // (a series that is a table is marked as one: `@block table`; colours: `@block table colours`, rows of as many as a
    // line says)
    const colours = t.kind === 'list' && t.colours ? lineCount(t.line, counts) ?? true : null;
    const b = asmBlockText({ kind: t.kind === 'list' && (t.table || t.colours) ? 'table' : 'data', lang, name: label, bytes: new Uint8Array(0), at: null, as: lohi ? 'lohi' : two ? 'words' : 'bytes', values: nums.list.map(v => fmtNum(nums.of, v)), note: said, per: t.kind === 'list' ? linePer(t.line, counts) : null, colours });
    const n = nums.list.length;
    return {
      lines: marked(strip(b.text)), what: lohi ? `two tables of ${plural(n, 'byte')}` : two ? `${plural(n, 'word')}, ${plural(bytes.length, 'byte')}` : plural(n, 'byte'),
      expect: lohi ? [{ label: `${label}_lo`, bytes: bytes.subarray(0, n) }, { label: `${label}_hi`, bytes: bytes.subarray(n) }] : [{ label, bytes }], bytes: bytes.length,
    };
  }
  // what is mixed: a record, a series of records or of series: a record a group of lines, its fields named beside them
  const lines: string[] = [`${cm} @block data`, tass ? label : `${label}:`, `${IN8}${cm} ${said}`];
  interface Run { dir: '.byte' | '.word'; vals: string[]; names: string[]; text?: string }
  const runs = (t: BlockType, v: unknown, name: string, out: Run[]): Run[] => {
    const last = () => out[out.length - 1];
    switch (t.kind) {
      case 'num': {
        const dir = t.of === 'word' || t.of === 'sword' ? '.word' : '.byte', l = last();
        if (l && l.dir === dir && l.text == null && l.vals.length < 16) { l.vals.push(fmtNum(t, v)); if (l.names[l.names.length - 1] !== name) l.names.push(name); }
        else out.push({ dir, vals: [fmtNum(t, v)], names: [name] });
        break;
      }
      case 'text': {
        const b = blockBytes(t, v, counts);
        for (let k = 0; k < Math.max(1, b.length); k += 16) out.push({ dir: '.byte', vals: [...b.subarray(k, k + 16)].map(x => `$${h2(x)}`), names: [name], text: k ? '' : JSON.stringify(v) });
        break;
      }
      case 'record': for (const f of t.fields) runs(f.type, (v as Record<string, unknown>)[f.name], name ? `${name}.${f.name}` : f.name, out); break;
      case 'list': (v as unknown[]).forEach((x, k) => runs(t.of, x, t.of.kind === 'num' ? name : `${name}[${k}]`, out)); break;
    }
    return out;
  };
  const write = (rs: Run[], lead: string) => rs.forEach((r, k) => {
    if (!r.vals.length) return;
    const note = `${k ? ' '.repeat(lead.length) : lead}${r.names.join(', ')}${r.text ? ` ${r.text}` : ''}`;
    lines.push(cmt(`${IN8}${r.dir} ${r.vals.join(', ')}`, note));
  });
  const size = blockTypeSize(t.kind === 'list' ? t.of : t, counts);
  let what: string;
  if (t.kind === 'list') {
    const a = value as unknown[], w = String(Math.max(0, a.length - 1)).length;
    a.forEach((x, k) => write(runs(t.of, x, '', []), `${String(k).padStart(w)}: `));
    if (!a.length) lines.push(`${IN8}${cm} nothing`);
    what = `${plural(a.length, t.of.kind === 'record' ? 'record' : 'row')}${size != null ? ` of ${plural(size, 'byte')}` : ''}, ${plural(bytes.length, 'byte')}`;
  } else { write(runs(t, value, '', []), ''); what = `a record, ${plural(bytes.length, 'byte')}`; }
  lines.push(`${cm} @end`);
  return { lines: marked(lines), what, expect: [{ label, bytes }], bytes: bytes.length };
}

/* ---- an output that is code: the script's lines checked, its bytes written as the instructions they are ---- */

/** a line of code without its texts (blanked) and its comment */
function plainCode(line: string, tass: boolean): string {
  let out = '', q = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = ''; out += ' '; continue; }
    if (c === '"' || c === '\'') { q = c; out += ' '; continue; }
    if (tass ? c === ';' : c === '/' && line[i + 1] === '/') break;
    out += c;
  }
  return out;
}

/** the marks of the blocks, in a comment of a line of code */
const CODE_MARK = /(?:\/\/|;)\s*@(?:block|end|script|then|endscript|generated|in|out)\b/;
/** what a block's code cannot have: what moves, or reads another way, the lines after the block, and what brings in
 *  or writes files */
const KICK_NO = /(?:^|[^\w.])(\.(?:pc|segment|segmentout|encoding|cpu|filenamespace|file|disk|plugin|importonce)\b|\.import\s+source\b)/i;
const TASS_NO = /(?:^|[^\w.])(\.(?:end|enc|cpu|include|binclude|offs|option|databank|dpage|as|al|xs|xl|autsiz|mansiz|comment|endc|endcomment)\b)/i;
const TASS_OPEN = /(?:^|[^\w.])\.(?:proc|block|if|ifeq|ifne|ifpl|ifmi|ifdef|ifndef|switch|macro|segment|function|struct|union|for|bfor|rept|brept|while|bwhile|logical|virtual|weak|section|namespace|page|with|encode|alignblk)\b/gi;
const TASS_CLOSE = /(?:^|[^\w.])\.(?:pend|endproc|bend|endblock|fi|endif|endswitch|endm|endmacro|endsegment|endf|endfunction|ends|endstruct|endu|endunion|next|endfor|endrept|endwhile|here|endlogical|endv|endvirtual|endweak|send|endsection|endn|endnamespace|endp|endpage|endwith|endencode|endalignblk)\b/gi;

/** what keeps a line a script gave from being a line of a block's code (null: nothing) */
function codeLineProblem(line: string, tass: boolean): string | null {
  if (CODE_MARK.test(line)) return 'has a mark of the blocks (@script, @in, @out, @generated, @block …): the block writes those itself';
  const p = plainCode(line, tass);
  if (!tass && (p.includes('/*') || p.includes('*/'))) return 'has a /* */ comment: // starts a comment in a block\'s code';
  if (/(?:^|[:{}])\s*\*\s*=/.test(p)) return 'sets where the code goes (*=): a block\'s code goes where the block is';
  if (!tass && /^\s*#[A-Za-z]/.test(p)) return `has ${/#\w+/.exec(p)![0]}: a block's code has no lines for the preprocessor`;
  const m = (tass ? TASS_NO : KICK_NO).exec(p);
  if (m) return `has ${m[1].replace(/\s+/g, ' ')}: a block's code cannot change where or how the lines after it are assembled, or bring in or write files`;
  return null;
}

/** what the lines of a script's code open and do not close (or close and did not open), which would take in the lines
 *  after the block (null: nothing) */
function codeBalance(lines: readonly string[], tass: boolean): string | null {
  let depth = 0;
  for (const l of lines) {
    const p = plainCode(l, tass);
    if (tass) {
      // (in the order they are written: a line can close one and open the next, as .else does not)
      const marks: { at: number; d: number }[] = [];
      for (const m of p.matchAll(TASS_OPEN)) marks.push({ at: m.index, d: 1 });
      for (const m of p.matchAll(TASS_CLOSE)) marks.push({ at: m.index, d: -1 });
      for (const m of marks.sort((a, b) => a.at - b.at)) { depth += m.d; if (depth < 0) return `the line "${shortLine(l)}" ends a block the code did not start`; }
    } else for (const c of p) {
      if (c === '{') depth++;
      else if (c === '}' && --depth < 0) return `the line "${shortLine(l)}" has a } for a { the code did not write`;
    }
  }
  return depth ? (tass ? `the code starts ${depth === 1 ? 'a block' : `${depth} blocks`} (.proc, .if, .macro …) it does not end` : `the code has ${depth === 1 ? 'a {' : `${depth} {`} it does not close`) : null;
}

/** what of a source is still open at a line: its first line (from 1), that line's text, and the line that closes it
 *  (null: it is not closed) */
export interface AsmWithin { line: number; text: string; close: number | null }

/**
 * The innermost thing still open at line `at` of a source (from 1; the lines before it are read): Kick Assembler's
 * `{ }` (a scope, a macro, an .if, a .for), 64tass's .proc, .block, .macro, .if … Null: the line is at the top level.
 * `after` is the first line read on from to find where it closes (`at` itself: nothing is left out).
 */
export function asmWithin(lines: readonly string[], at: number, after: number, lang: ScriptLang): AsmWithin | null {
  const tass = langIs(lang) === '64tass', stack: number[] = [];
  let comment = false, close: number | null = null, want = -1;
  // (a line's code: no texts, no comments, Kick Assembler's /* */ over lines too)
  const plain = (l: string): string => {
    if (tass) return plainCode(l, true);
    let out = '', q = '';
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (comment) { if (c === '*' && l[i + 1] === '/') { comment = false; i++; } continue; }
      if (q) { if (c === q) q = ''; continue; }
      if (c === '"' || c === '\'') { q = c; continue; }
      if (c === '/' && l[i + 1] === '/') break;
      if (c === '/' && l[i + 1] === '*') { comment = true; i++; continue; }
      out += c;
    }
    return out;
  };
  const step = (k: number) => {
    const p = plain(lines[k]), marks: { at: number; d: number }[] = [];
    if (tass) { for (const m of p.matchAll(TASS_OPEN)) marks.push({ at: m.index, d: 1 }); for (const m of p.matchAll(TASS_CLOSE)) marks.push({ at: m.index, d: -1 }); marks.sort((a, b) => a.at - b.at); }
    else for (let i = 0; i < p.length; i++) if (p[i] === '{' || p[i] === '}') marks.push({ at: i, d: p[i] === '{' ? 1 : -1 });
    for (const m of marks) {
      if (m.d > 0) stack.push(k + 1);
      else { stack.pop(); if (want >= 0 && close == null && stack.length < want) close = k + 1; }
    }
  };
  for (let k = 0; k < Math.min(at - 1, lines.length); k++) step(k);
  if (!stack.length) return null;
  const line = stack[stack.length - 1];
  want = stack.length;
  for (let k = Math.max(after, at) - 1; k < lines.length && close == null; k++) step(k);
  return { line, text: shortLine(lines[line - 1]), close };
}

const shortLine = (l: string) => { const s = l.trim(); return s.length > 48 ? `${s.slice(0, 47)}…` : s; };

/**
 * Bytes written as the instructions they are, a line each: a branch to an instruction of the same bytes goes to a
 * label (`fresh` names it), any other by its distance (`*+5`); what is no documented instruction, an instruction the
 * bytes end in the middle of, and an absolute instruction on a zero page address (an assembler would make it the zero
 * page's, a byte shorter) are `.byte` lines that say what they are. `first` is the line (from 0) the first byte is on.
 */
function bytesCode(bytes: readonly number[], tass: boolean, fresh: () => string): { lines: string[]; first: number } {
  const n = bytes.length, cm = tass ? ';' : '//';
  interface In { at: number; len: number; text: string | null; to?: number; mn?: string; note?: string }
  const ins: In[] = [], starts = new Set<number>();
  for (let i = 0; i < n;) {
    const o = OPC[bytes[i]];
    starts.add(i);
    if (o.ill || o.jam) { ins.push({ at: i, len: 1, text: null, note: 'not one of the 6510\'s documented instructions' }); i++; continue; }
    if (i + o.len > n) { ins.push({ at: i, len: n - i, text: null, note: `${o.mn.toLowerCase()}, cut short: the bytes end in it` }); break; }
    const lo = bytes[i + 1], w = lo | (bytes[i + 2] << 8), mn = o.mn.toLowerCase();
    let arg = '';
    switch (o.mode) {
      case 'imm': arg = ` #$${h2(lo)}`; break;
      case 'zp': arg = ` $${h2(lo)}`; break; case 'zpx': arg = ` $${h2(lo)},x`; break; case 'zpy': arg = ` $${h2(lo)},y`; break;
      case 'izx': arg = ` ($${h2(lo)},x)`; break; case 'izy': arg = ` ($${h2(lo)}),y`; break;
      case 'abs': arg = ` $${h4(w)}`; break; case 'abx': arg = ` $${h4(w)},x`; break; case 'aby': arg = ` $${h4(w)},y`; break;
      case 'ind': arg = ` ($${h4(w)})`; break;
      default: break;
    }
    if (o.mode === 'rel') ins.push({ at: i, len: 2, text: '', mn, to: i + 2 + ((lo ^ 0x80) - 0x80) });
    else if ((o.mode === 'abs' || o.mode === 'abx' || o.mode === 'aby') && w < 0x100) ins.push({ at: i, len: 3, text: null, note: `${mn}${arg}, with its address as two bytes` });
    else ins.push({ at: i, len: o.len, text: mn + arg });
    i += o.len;
  }
  // a branch to an instruction of these bytes (or to right after them) gets a label there
  const labels = new Map<number, string>();
  for (const x of ins) if (x.to != null && x.to >= 0 && (starts.has(x.to) || x.to === n) && !labels.has(x.to)) labels.set(x.to, '');
  for (const at of [...labels.keys()].sort((a, b) => a - b)) labels.set(at, fresh());
  const lines: string[] = [];
  let first = -1;
  const label = (at: number) => { const l = labels.get(at); if (l != null) lines.push(tass ? l : `${l}:`); };
  for (const x of ins) {
    label(x.at);
    if (first < 0) first = lines.length;
    if (x.text === null) {
      // (eight to a line; what they are is said on the first)
      for (let k = 0; k < x.len; k += 8) {
        const row = `${IN8}.byte ${bytes.slice(x.at + k, x.at + Math.min(x.len, k + 8)).map(b => `$${h2(b)}`).join(', ')}`;
        lines.push(k ? row : `${row.padEnd(Math.max(tass ? 40 : 48, row.length + 2))}${cm} ${x.note}`);
      }
    } else if (x.to != null) {
      const d = x.to - x.at;
      lines.push(`${IN8}${x.mn} ${labels.get(x.to) ?? (d < 0 ? `*-${-d}` : `*+${d}`)}`);
    } else lines.push(`${IN8}${x.text}`);
  }
  label(n);
  return { lines, first: Math.max(0, first) };
}

/** where the bytes a script gave are in an output's lines: the line (from 0) the first of them is on */
interface CodeBytesAt { line: number; bytes: Uint8Array }

/**
 * An output that is code: the label, what the output is, and the code: the script's lines (each checked: nothing that
 * moves or takes in the lines after the block) and its bytes as instructions. The lines are laid out by `rules`
 * (`lines`), and kept as the script gave them too (`raw`): scriptBlockFinish writes the first only when both make the
 * same bytes. `taken` says whether a name is one the sources or another output has.
 */
function codeText(p: BlockPort, code: BlockCode, label: string, lang: ScriptLang, said: string, rules: AsmFormatRules, taken: (name: string) => boolean): OutputText {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//';
  const raw: string[] = [tass ? label : `${label}:`, `${IN8}${cm} ${said}`], rawAt: CodeBytesAt[] = [], texts: string[] = [];
  const mine = new Set<string>([label]);
  let k = 0, byteCount = 0;
  const fresh = (): string => { for (;;) { const name = `${label}_${++k}`; if (!taken(name) && !mine.has(name)) { mine.add(name); return name; } } };
  for (const part of code) {
    if (typeof part === 'string') {
      const bad = codeLineProblem(part, tass);
      if (bad) throw new BlockError(`${p.name}: the line "${shortLine(part)}" ${bad}`);
      raw.push(part); texts.push(part);
    } else {
      const r = bytesCode(part, tass, fresh);
      rawAt.push({ line: raw.length + r.first, bytes: Uint8Array.from(part) });
      raw.push(...r.lines);
      byteCount += part.length;
    }
  }
  const open = codeBalance(texts, tass);
  if (open) throw new BlockError(`${p.name}: ${open}: it would take in the lines after the block`);
  // the names the script's lines define (those of the bytes' labels are free already)
  const names = [...new Set(asmNames(texts.join('\n'), lang).filter(x => x.def).map(x => x.name))];
  for (const n of names) if (mine.has(n)) throw new BlockError(`${p.name}: the code defines ${n}, which is ${n === label ? 'the output\'s own label (the block writes it before the code)' : 'a label the block gives the code\'s bytes'}`);
  // laid out by the rules: where each line went
  const { changes } = asmFormat(raw, rules, lang);
  const lines = [...raw], grown = new Map<number, number>();
  for (let c = changes.length - 1; c >= 0; c--) { lines.splice(changes[c].line - 1, 1, ...changes[c].text); grown.set(changes[c].line - 1, changes[c].text.length - 1); }
  const moved = (line: number): number => { let at = line; for (const [l, g] of grown) if (l < line || l === line) at += g; return at; };
  const at = rawAt.map(x => ({ line: moved(x.line), bytes: x.bytes }));
  const what = [texts.length ? `${texts.length} line${texts.length === 1 ? '' : 's'}` : '', byteCount ? `${byteCount} byte${byteCount === 1 ? '' : 's'} as instructions` : ''].filter(Boolean).join(' and ');
  return { lines, what: `code: ${what}`, expect: [{ label, bytes: typeof code[0] !== 'string' && rawAt.length ? rawAt[0].bytes : new Uint8Array(0) }], bytes: byteCount, code: { raw, at, rawAt, names } };
}

/* ---- a run's outputs written, and checked ---- */

/** the most lines a block's outputs are */
export const BLOCK_LINES = 40000;

export interface ScriptBlockPlan {
  /** the block can be written: nothing is wrong (what is in `warnings` is said, and does not stop it) */
  ok: boolean;
  problems: string[];
  warnings: string[];
  /** the block's lines (its head, `@generated`, the outputs, `@endscript`), and where they go: in place of the lines
   *  `from` to `to` of the source (the block as it was), or before line `at` */
  text: string;
  edit: { from: number; to: number } | null;
  at: number;
  /** the source with the block in it */
  newText: string;
  outputs: { name: string; label: string; type: string; what: string }[];
  /** the bytes of the tables */
  bytes: number;
  /** the bytes the outputs that are code make in the program (0: no code, or the program was not made) */
  code: number;
  lines: number;
  /** how the sources were checked with the block in them (null: they were not) */
  verified: string | null;
  /** the lines the block had were changed by hand since Mimir wrote them (or were never Mimir's): they go */
  edited: boolean;
  /** the inputs as the sources with the block in them give them, when they are others than the script was run with
   *  (the program did not assemble before the block was in it, or a table moved): the script run again with these,
   *  and its outputs finished with them, settles it */
  again?: ScriptBlockPrepared;
  /** what of the source the block is inside (a scope, a macro, an .if …; null: nothing, it is at the top level) */
  within?: AsmWithin | null;
}

/** A script block's head as a job writes it (its @script, @in and @out lines), in the comments of the job's assembler. */
export const scriptBlockHeadLines = (job: Pick<ScriptBlockJob, 'script' | 'ins' | 'outs' | 'world' | 'then'>): string[] =>
  headLines(job, scriptBlockSpec(job.script.source, job.script.code), langIs(job.world.lang) === '64tass' ? ';' : '//');

/** how a script block's head is written: the script's name and the inputs given; each script after it (`@then`), the
 *  inputs given and those it takes from the scripts before it (`<-`); the labels of the last script's outputs.
 *  `then`: what the scripts after the first declare, when it has been read already */
function headLines(job: Pick<ScriptBlockJob, 'script' | 'ins' | 'outs' | 'then'>, spec: ScriptBlockSpec, cm: string, then?: readonly ScriptBlockSpec[]): string[] {
  const steps = [{ script: job.script, spec, ins: job.ins, takes: {} as Readonly<Record<string, string>> }, ...(job.then ?? []).map((x, k) => ({ script: x.script, spec: then?.[k] ?? scriptBlockSpec(x.script.source, x.script.code), ins: x.ins, takes: x.takes }))];
  const rows = steps.map(x => x.spec.inputs.filter(p => p.name in x.takes || (x.ins[p.name] ?? '').trim() !== ''));
  const outs = steps[steps.length - 1].spec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  const w = Math.max(0, ...rows.flat().map(p => p.name.length), ...outs.map(p => p.name.length));
  const name = (n: string) => (/^[\w.-]+$/.test(n) ? n : `"${n}"`);
  return [
    ...steps.flatMap((x, k) => [`${cm} @${k ? 'then' : 'script'} ${name(x.script.name)}`, ...rows[k].map(p => (p.name in x.takes ? `${cm} @in  ${p.name.padEnd(w)} <- ${x.takes[p.name]}` : `${cm} @in  ${p.name.padEnd(w)} = ${oneLine(x.ins[p.name])}`))]),
    ...outs.map(p => `${cm} @out ${p.name.padEnd(w)} = ${job.outs[p.name].trim()}`),
  ];
}

/**
 * A run's outputs made the block's lines, and the sources checked with them in: `run` is what the script gave (null:
 * it gave nothing, `runProblem` says why). `sources` is everything the check reads (the sources' texts as they are
 * now, the data they load, what they import from outside), `main` the main file, `args` the assembler's arguments.
 * `draft`: the lines only, the sources not assembled with them (what a block would be, shown before it is run).
 */
export function scriptBlockFinish(job: ScriptBlockJob, prep: ScriptBlockPrepared, run: ScriptBlockResult | null, sources: { vfs: Vfs; main: string; args?: readonly string[] }, runProblem?: string | null, draft = false, ran?: Readonly<Record<string, unknown>> | null): ScriptBlockPlan {
  const { world: W, block } = job, lang = W.lang, cm = langIs(lang) === '64tass' ? ';' : '//';
  // (scripts in series: the outputs are the last script's, and its inputs, `ran`, those it ran with: what it took from
  // the scripts before it is among them)
  const outSpec = scriptBlockOutSpec(prep), outInputs: Readonly<Record<string, unknown>> = ran ?? (prep.then?.length ? prep.then[prep.then.length - 1].inputs : prep.inputs);
  const problems = [...prep.problems], warnings: string[] = [];
  const srcLines = job.text.split(/\r?\n/), nl = /\r\n/.test(job.text) ? '\r\n' : '\n';
  const at = block ? block.line : Math.max(1, Math.min(job.at ?? srcLines.length + 1, srcLines.length + 1));
  const plan: ScriptBlockPlan = { ok: false, problems, warnings, text: '', edit: block ? { from: block.line, to: block.last } : null, at, newText: job.text, outputs: [], bytes: 0, code: 0, lines: 0, verified: null, edited: false };
  if (block) plan.edited = scriptBlockEdited(job.text, block);
  if (runProblem) problems.push(runProblem);
  if (problems.length || !run) { if (!problems.length) problems.push('the script gave nothing'); return plan; }

  // each output's lines (`body`), and for code also as the script gave it, not laid out (`rawBody`)
  const outs = outSpec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  const encBefore = asmEncodingAt(job.text, at, lang), body: string[] = [], rawBody: string[] = [], written: (OutputText & { from: number; rawFrom: number })[] = [];
  const own = block ? { file: block.file, from: block.line, to: block.last } : null;
  const inSources = (n: string) => (W.defs.get(n) ?? []).find(x => !(own && x.file === own.file && x.line >= own.from && x.line <= own.to)) ?? null;
  const labels = new Set(outs.flatMap(p => outputLabels(p.type, job.outs[p.name].trim())));
  // (how many numbers a line an output writes can be an output that is a number: the script gives it, written or not)
  const counts: Record<string, unknown> = { ...outInputs };
  for (const p of outSpec.outputs) if (p.type.kind === 'num' && !(p.name in counts) && typeof run.outputs[p.name] === 'number') counts[p.name] = run.outputs[p.name];
  const lineNames = new Set(outs.flatMap(p => (p.type.kind === 'list' && typeof p.type.line === 'string' ? [p.type.line] : [])));
  const marks = job.marks ?? (block ? scriptBlockMarks(job.text, block, job.outs) : {});
  for (const p of outs) {
    if (!(p.name in run.outputs)) { problems.push(`the script gave no output ${p.name}: block.output("${p.name}", …) gives it`); continue; }
    try {
      const value = blockValue(p.type, run.outputs[p.name], p.name, outInputs);
      const o = outputText(p, value, job.outs[p.name].trim(), lang, counts, encBefore, W.format ?? DEFAULT_ASM_FORMAT, n => labels.has(n) || !!inSources(n), marks[p.name]);
      // the names a code's own lines define are new ones
      for (const n of o.code?.names ?? []) {
        const d = inSources(n);
        if (d) problems.push(`the output ${p.name}: its code defines ${n}, which the sources have already (${d.file} line ${d.line})`);
        else if (labels.has(n)) problems.push(`the output ${p.name}: its code defines ${n}, which is the label of an output of the block`);
        labels.add(n);
      }
      written.push({ ...o, from: body.length, rawFrom: rawBody.length });
      body.push(...o.lines); rawBody.push(...(o.code?.raw ?? o.lines));
      plan.outputs.push({ name: p.name, label: job.outs[p.name].trim(), type: p.typeText, what: o.what });
      if (!o.code) plan.bytes += o.bytes;
    } catch (e) { if (!(e instanceof BlockError)) throw e; problems.push(`the output ${e.message.startsWith(p.name) ? e.message : `${p.name}: ${e.message}`}`); }
  }
  for (const k of Object.keys(run.outputs)) if (!outs.some(p => p.name === k) && !lineNames.has(k) && outSpec.outputs.some(p => p.name === k)) warnings.push(`the script's output ${k} is not written: the block gives it no label`);
  if (plan.bytes > BLOCK_BYTES) problems.push(`the outputs are ${plan.bytes} bytes together: ${BLOCK_BYTES} at most`);
  if (Math.max(body.length, rawBody.length) > BLOCK_LINES) problems.push(`the outputs are ${Math.max(body.length, rawBody.length)} lines: ${BLOCK_LINES} at most`);
  if (problems.length) return plan;

  const head = headLines(job, prep.spec, cm, prep.then?.map(x => x.spec));
  const make = (b: readonly string[]) => {
    const gen = `${cm} @generated ${bodySum(b)} ${prep.sum} - Mimir wrote the lines down to @endscript from the script: run the block again in place of changing them`;
    const all = [...head, gen, ...b, `${cm} @endscript`], next = [...srcLines];
    if (block) next.splice(block.line - 1, block.last - block.line + 1, ...all); else next.splice(at - 1, 0, ...all);
    return { all, newText: next.join(nl) };
  };
  const assemble = (text: string): AsmCheck | null => {
    try { return checkAsm({ ...sources.vfs, [job.file]: text }, sources.main, lang, { args: sources.args }); }
    catch (e) { problems.push(`the sources could not be checked with the block in them: ${e instanceof Error ? e.message : String(e)}`); return null; }
  };
  // the sources assembled with the block in them: they still assemble, each label has the script's bytes, and the
  // inputs read as they did
  if (draft) {
    const d = make(body);
    plan.text = `${d.all.join('\n')}\n`; plan.lines = d.all.length; plan.newText = d.newText; plan.ok = true;
    return plan;
  }
  let made = make(body), trial = assemble(made.newText), asGiven = false;
  const codes = written.filter(o => o.code);
  if (trial && codes.length && rawBody.join('\n') !== body.join('\n')) {
    // code is laid out by the rules only when that makes the same bytes as the lines the script gave
    const rawMade = make(rawBody), rawTrial = assemble(rawMade.newText);
    const same = !!rawTrial && rawTrial.ok === trial.ok && (!trial.ok || sameProgram(trial, rawTrial));
    if (rawTrial && !same) {
      if (rawTrial.ok) warnings.push('the code is written as the script gave it, not laid out by the rules: laid out its lines made another program');
      made = rawMade; trial = rawTrial; asGiven = true;
    }
  }
  plan.text = `${made.all.join('\n')}\n`; plan.lines = made.all.length; plan.newText = made.newText;
  if (trial && !trial.ok) {
    const first = trial.problems[0], said = first ? `${first.file}${first.line ? ` line ${first.line}` : ''}: ${first.msg}` : 'no program';
    // (the sources did not assemble before either: what is wrong in the block's own lines is the block's all the same)
    const mine = trial.problems.find(p => p.file === job.file && p.line != null && p.line >= at && p.line < at + made.all.length);
    if (!W.check || W.check.ok) {
      // (too big for where it is: how big it is and how much room there is)
      const room = /past \$ffff|written twice/.test(first?.msg ?? '') ? prep.room ?? scriptBlockRoom(job, sources) : null;
      const big = room && plan.bytes > room.bytes ? `: the block is ${plan.bytes} bytes, and where it is, from $${h4(room.at)}, there is room for ${room.bytes}` : '';
      problems.push(`with the block in them the sources do not assemble (${said})${big}: nothing is written`);
    }
    else if (mine) problems.push(`the block's own lines do not assemble (its line ${mine.line! - at + 1}: ${mine.msg}): nothing is written`);
    else warnings.push(`the sources do not assemble (${said}), with the block or without it: its ${codes.length === written.length ? 'code' : 'tables'} could not be checked in the program`);
  } else if (trial) {
    const bad: string[] = [], t = trial;
    const differs = (a: number, bytes: Uint8Array) => bytes.findIndex((b, i) => !t.asm.written[a + i] || t.asm.mem[a + i] !== b);
    // the bytes each line of the source wrote, and where the block's own lines are
    const fi = t.files.indexOf(job.file) + 1, lineAt = new Map<number, number>(), lineBytes = new Map<number, number>();
    if (fi > 0) for (let a = 0; a < 0x10000; a++) if (t.asm.written[a] && t.fileOf[a] === fi) { const l = t.asm.lines[a]; if (!lineAt.has(l)) lineAt.set(l, a); lineBytes.set(l, (lineBytes.get(l) ?? 0) + 1); }
    const bodyAt = at + head.length + 1;
    const wrote = (o: (typeof written)[number]) => { const from = bodyAt + (asGiven ? o.rawFrom : o.from), n = asGiven && o.code ? o.code.raw.length : o.lines.length; let b = 0; for (let l = from; l < from + n; l++) b += lineBytes.get(l) ?? 0; return b; };
    // what the block is inside (a scope, a macro, an .if): a name written there is the program's under that one's name
    // (main.sine), or no name of the program at all
    const within = plan.within = asmWithin(srcLines, at, block ? block.last + 1 : at, lang);
    const full = (label: string): string | null => {
      if (t.names.has(label)) return label;
      const q = [...t.names.keys()].filter(k => k.endsWith(`.${label}`));
      return q.length === 1 ? q[0] : null;
    };
    const scoped: string[] = [], lost: string[] = [], left: string[] = [];
    let silent = false;
    for (const o of written) {
      for (const x of o.expect) {
        const name = full(x.label), a = name == null ? null : t.names.get(name)!;
        if (a == null || a < 0 || a + x.bytes.length > 0x10000) { lost.push(`the label ${x.label}`); if (x.bytes.length && !wrote(o)) silent = true; continue; }
        if (name !== x.label) scoped.push(name!);
        const k = differs(a, x.bytes);
        if (k === 0 && !t.asm.written[a] && !wrote(o)) left.push(x.label);
        else if (k >= 0) bad.push(`${x.label}: the byte at ${x.label}+${k} is ${t.asm.written[a + k] ? `$${h2(t.asm.mem[a + k])}` : 'not there'} in the program and $${h2(x.bytes[k])} from the script`);
      }
      if (o.constant && Number.isInteger(o.constant.value)) {
        const name = full(o.constant.label);
        if (name == null) lost.push(`the constant ${o.constant.label}`);
        else if (t.names.get(name) !== o.constant.value) bad.push(`the constant ${o.constant.label} is ${String(t.names.get(name))} in the program and ${o.constant.value} from the script`);
        else if (name !== o.constant.label) scoped.push(name);
      }
    }
    // (said once for the block, with where it is and what to do: not as bytes that differ)
    const some = (l: readonly string[]) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ` and ${l.length - 3} more` : ''}`;
    const inside = within ? `${langIs(lang) === '64tass' ? 'the part' : 'the { }'} that ${job.file} line ${within.line} starts ("${within.text}")` : '';
    const out = within ? `${block ? 'Move the block to lines outside it' : 'Put the caret on a line outside it'}${within.close != null ? ` (below line ${within.close}, which ends it)` : ''}${block ? '' : ' and insert the block there'}` : '';
    if (lost.length && within) problems.push(`the block ${block ? 'is' : 'would be'} inside ${inside}, ${silent ? 'and its lines are not assembled there (a macro\'s lines are assembled where the macro is used, an .if\'s when it is true)' : 'and a name written there is known only to the lines inside it'}: ${some(lost)} would not be ${lost.length === 1 ? 'a name' : 'names'} of the program. ${out}. Nothing is written`);
    else if (lost.length) problems.push(`with the block in the source the program does not have ${some(lost)}: the block's lines are not assembled where they are, or their names are known only there. Nothing is written`);
    if (left.length) problems.push(`the bytes of ${some(left)} are not in the program: ${within ? `the block ${block ? 'is' : 'would be'} inside ${inside}, which the assembler leaves out${langIs(lang) === '64tass' ? ' (64tass assembles a .proc only when a line uses it)' : ''}. ${out}` : 'the lines are where the assembler writes no bytes of the program (a segment that is not part of the program\'s file)'}. Nothing is written`);
    if (scoped.length && within && !lost.length && !left.length) warnings.push(`the block is inside ${inside}: lines outside it reach ${scoped.length === 1 ? 'its name' : 'its names'} as ${some(scoped)}`);
    // code: the bytes the script gave are where their lines are, and the names the sources had are all still there
    let codeBytes = 0, codeChecked = false;
    if (codes.length) {
      for (const o of codes) {
        const from = bodyAt + (asGiven ? o.rawFrom : o.from), count = asGiven ? o.code!.raw.length : o.lines.length;
        let n = 0;
        for (let l = from; l < from + count; l++) n += lineBytes.get(l) ?? 0;
        codeBytes += n;
        const mine = plan.outputs.find(x => x.label === o.expect[0].label);
        if (mine) mine.what = `${mine.what}, ${n} byte${n === 1 ? '' : 's'} in the program`;
        for (const x of asGiven ? o.code!.rawAt : o.code!.at) {
          codeChecked = true;
          const a = lineAt.get(from + x.line);
          if (a == null) { bad.push(`${o.expect[0].label}: the bytes the script gave are not in the program (the block's line ${from + x.line - at + 1})`); continue; }
          const k = differs(a, x.bytes);
          if (k >= 0) bad.push(`${o.expect[0].label}: the byte ${k} of the bytes the script gave is ${t.asm.written[a + k] ? `$${h2(t.asm.mem[a + k])}` : 'not there'} in the program and $${h2(x.bytes[k])} from the script`);
        }
      }
      if (W.check) {
        const gone = [...W.check.names.keys()].filter(k => !t.names.has(k) && inSources(k.slice(k.lastIndexOf('.') + 1)));
        if (gone.length) problems.push(`with the block in them the sources no longer have ${gone.slice(0, 3).join(', ')}${gone.length > 3 ? ` and ${gone.length - 3} more` : ''}: the code takes in lines after it: nothing is written`);
      }
    }
    plan.code = codeBytes;
    // (a block that is in the wrong place has been told so: its bytes are not said to differ too)
    if (!lost.length && !left.length) for (const b of bad.slice(0, 4)) problems.push(`the lines do not make what the script gave (${b}): nothing is written`);
    if (!bad.length && !problems.length) {
      // the inputs once more, from the sources with the block in them
      const files = W.files.map(f => (f.path === job.file ? { path: f.path, text: plan.newText } : f));
      const nextBlock = asmScriptBlocks([{ path: job.file, text: plan.newText }]).blocks.find(b => b.line === at) ?? null;
      const again = scriptBlockPrepare({ ...job, world: blockWorld(t, files, lang, W.format), text: plan.newText, block: nextBlock });
      if (again.problems.length) problems.push(`with the block in the source its inputs cannot be read (${again.problems[0]})`);
      else if (again.sum !== prep.sum) plan.again = again;
      else {
        const tables = written.filter(o => o.expect.length && !o.code).length, consts = written.filter(o => o.constant).length;
        const held = [tables === 1 ? 'the table holds' : tables ? 'the tables hold' : '', consts === 1 ? 'the constant is' : consts ? 'the constants are' : ''].filter(Boolean).join(' and ');
        const code = codes.length ? `the code is ${codeBytes} byte${codeBytes === 1 ? '' : 's'}${codeChecked ? ', with the bytes the script gave where its lines are' : ''}` : '';
        plan.verified = `with the block in them the sources assemble (${t.bytes} bytes)${held ? `, and ${held} what the script gave` : ''}${code ? `${held ? ';' : ','} ${code}` : ''}`;
      }
    }
  }
  plan.ok = !problems.length && !plan.again;
  return plan;
}

/** two checks made the same program: the same bytes at the same addresses */
function sameProgram(a: AsmCheck, b: AsmCheck): boolean {
  for (let i = 0; i < 0x10000; i++) if (a.asm.written[i] !== b.asm.written[i] || (a.asm.written[i] && a.asm.mem[i] !== b.asm.mem[i])) return false;
  return true;
}

/* ---- how the blocks of the sources stand ---- */

/** how a block stands: `new` not run yet, `ok` as its script and inputs make it, `stale` its script or an input has
 *  changed since it was run, `edited` its lines were changed by hand, `broken` it cannot run as it is (`msg` why),
 *  `unknown` the program does not assemble, so its inputs cannot be read */
export type ScriptBlockState = 'new' | 'ok' | 'stale' | 'edited' | 'broken' | 'unknown';
export interface ScriptBlockStatus { block: AsmScriptBlock; state: ScriptBlockState; msg: string; script: BlockScript | null }

/** the job of a block as the source has it */
/** (`find`: the script of a name, for the scripts after the first of a block that has them in series; one it does
 *  not find is `missing`, which the job's inputs read say) */
export function scriptBlockJob(world: BlockWorld, block: AsmScriptBlock, script: BlockScript, find?: (name: string) => BlockScript | null): ScriptBlockJob {
  const then = block.then.map((x): BlockStep => {
    const sc = find?.(x.script) ?? null;
    return { script: sc ?? { name: x.script, source: '' }, ins: Object.fromEntries(x.ins.map(i => [i.name, i.value])), takes: Object.fromEntries(x.takes.map(t => [t.name, t.from])), ...(sc ? {} : { missing: true }) };
  });
  return { world, file: block.file, text: world.files.find(f => f.path === block.file)?.text ?? '', block, script, ins: Object.fromEntries(block.ins.map(i => [i.name, i.value])), outs: Object.fromEntries(block.outs.map(o => [o.name, o.label])), ...(then.length ? { then } : {}) };
}

/** the names of the scripts a block calls, in the order they run */
export const scriptBlockScripts = (b: Pick<AsmScriptBlock, 'script' | 'then'>): string[] => [b.script, ...b.then.map(x => x.script)];

/** How each script block of the sources stands (`script`: the script of a name, null when there is none). */
export function scriptBlockStates(world: BlockWorld, blocks: readonly AsmScriptBlock[], script: (name: string) => BlockScript | null): ScriptBlockStatus[] {
  return blocks.map((block): ScriptBlockStatus => {
    const s = block.script ? script(block.script) : null;
    if (!s) return { block, state: 'broken', msg: block.script ? `no script is called "${block.script}" (JavaScript or Python, in the project or the library)` : 'the block names no script', script: null };
    const text = world.files.find(f => f.path === block.file)?.text ?? '';
    const edited = scriptBlockEdited(text, block);
    if (block.end == null) return { block, state: 'broken', msg: 'the block has no @endscript', script: s };
    let prep: ScriptBlockPrepared;
    try { prep = scriptBlockPrepare(scriptBlockJob(world, block, s, script)); } catch (e) { return { block, state: 'broken', msg: e instanceof Error ? e.message : String(e), script: s }; }
    if (prep.problems.length) {
      // (a program that does not assemble has no tables to read: nothing is said of the block until it does)
      if (world.check && !world.check.ok && prep.spec.problems.length === 0) return { block, state: 'unknown', msg: 'the program does not assemble: the block\'s inputs cannot be read', script: s };
      return { block, state: 'broken', msg: prep.problems[0], script: s };
    }
    if (edited) return { block, state: 'edited', msg: block.made ? 'its lines were changed by hand since the script wrote them: running it writes them again' : 'it has lines the script did not write: running it writes over them', script: s };
    if (!block.made) return { block, state: 'new', msg: 'it has not been run yet', script: s };
    if (world.check && !world.check.ok) return { block, state: 'unknown', msg: 'the program does not assemble: whether the block is as its inputs make it cannot be told', script: s };
    if (block.made.inputs !== prep.sum) return { block, state: 'stale', msg: `${block.then.length ? 'a script of the block' : `the script "${s.name}"`} or an input of the block has changed since it was run: run it again`, script: s };
    return { block, state: 'ok', msg: block.then.length ? 'as its scripts and their inputs make it' : 'as its script and its inputs make it', script: s };
  });
}

/* ---- a block run: its inputs read, the script run, its lines made ---- */

/** what a run of a block's script gave: its outputs (null: none), or why it gave none */
export interface ScriptBlockRan { block?: ScriptBlockResult | null; problem?: string | null }

/**
 * A block run from its inputs to its lines: the inputs are read and checked (nothing is run while one is wrong), `run`
 * runs the script with them, and its outputs are made the block's lines and checked in the sources (scriptBlockFinish).
 * When the sources with the block in them give the inputs other values than the script was run with (they did not
 * assemble before the block's tables were there, or a table an input reads moved), the script is run once more with
 * those; a block that does not settle then is not written. `runs`: how many times the script ran.
 */
export async function scriptBlockRun(job: ScriptBlockJob, sources: { vfs: Vfs; main: string; args?: readonly string[] }, run: BlockRunner): Promise<{ plan: ScriptBlockPlan; prep: ScriptBlockPrepared; runs: number }> {
  // (the room only for a script that reads it: it takes the sources assembled once more)
  const room = [job.script, ...(job.then ?? []).map(x => x.script)].some(scriptReadsRoom) ? scriptBlockRoom(job, sources) : null;
  let prep: ScriptBlockPrepared = { ...scriptBlockPrepare(job), room }, runs = 0;
  for (;;) {
    prep = { ...prep, room };
    if (prep.problems.length) return { plan: scriptBlockFinish(job, prep, null, sources), prep, runs };
    const r = await scriptBlockSeries(job, prep, run);
    runs++;
    const plan = scriptBlockFinish(job, prep, r.block ?? null, sources, r.problem ?? null, false, r.inputs);
    if (!plan.again) return { plan, prep, runs };
    if (runs >= 3) {
      plan.problems.push('the block does not settle: with its tables in the source its inputs read other values each time (an input reads what the block\'s own tables move or make)');
      return { plan, prep, runs };
    }
    prep = plan.again;
  }
}

/** how a script of a block is run: with its inputs, the block's job as read, and which script of the block it is
 *  (a block of one script: that one). `runs` of scriptBlockRun counts each time all of them ran */
export type BlockRunner = (inputs: Record<string, unknown>, prep: ScriptBlockPrepared, step: BlockRunStep) => Promise<ScriptBlockRan> | ScriptBlockRan;

/**
 * A block's scripts run one after the other (a block of one script: that one): each is given the inputs the block
 * writes for it and, where an input takes it, what a script before it gave, checked against the input's type as a value
 * the block writes is; a script that stops, or gives nothing a later one takes, ends the run (`problem` says which).
 * What the last one gave is the block's, with the inputs it ran with (`inputs`). scriptBlockRun runs a block so and
 * writes its lines; Insert block's preview runs a series so alone, for its frames (`run` may change the inputs it is
 * given: a script after it that takes one takes it as it was run with).
 */
export async function scriptBlockSeries(job: ScriptBlockJob, prep: ScriptBlockPrepared, run: BlockRunner): Promise<ScriptBlockRan & { inputs?: Record<string, unknown> }> {
  const steps = [{ script: job.script, spec: prep.spec, inputs: prep.inputs, takes: [] as BlockTake[] }, ...(prep.then ?? [])], n = steps.length;
  const ran: { inputs: Record<string, unknown>; outputs: Record<string, unknown> }[] = [];
  let last: ScriptBlockRan = {};
  for (let k = 0; k < n; k++) {
    const x = steps[k], inputs: Record<string, unknown> = { ...x.inputs }, who = `the script "${x.script.name}" (${k + 1} of ${n})`;
    // (the numbers first: a series' count may be one of them)
    const num = (t: BlockTake) => x.spec.inputs.find(p => p.name === t.name)?.type.kind === 'num';
    for (const t of [...x.takes].sort((a, b) => +num(b) - +num(a))) {
      const port = x.spec.inputs.find(p => p.name === t.name), src = steps[t.step].script.name, v = (t.input ? ran[t.step].inputs : ran[t.step].outputs)[t.from];
      if (!port) continue;
      if (v === undefined) return { problem: `the script "${src}" gave no output ${t.from}, which the input ${t.name} of the script "${x.script.name}" takes: block.output("${t.from}", …) gives it` };
      try { inputs[t.name] = blockValue(port.type, v, t.name, inputs); }
      catch (e) { if (!(e instanceof BlockError)) throw e; return { problem: `the input ${e.message.startsWith(t.name) ? e.message : `${t.name}: ${e.message}`} (${who} takes it from ${t.from} of the script "${src}", and it is ${port.typeText})` }; }
    }
    const outputs = k === n - 1 ? Object.keys(job.outs) : [...new Set(steps.slice(k + 1).flatMap(y => y.takes.filter(t => t.step === k && !t.input).map(t => t.from)))];
    const r = await run(inputs, prep, { script: x.script, index: k, of: n, outputs });
    if (r.problem || !r.block) return n === 1 ? r : { ...r, block: null, problem: `${who}: ${r.problem ?? 'it gave nothing'}` };
    ran.push({ inputs, outputs: r.block.outputs });
    last = r;
  }
  return { ...last, inputs: ran[n - 1].inputs };
}

/** where a block is in the program and how many bytes its lines can be there */
export interface BlockRoom { at: number; bytes: number }

const ROOM_PROBE = 'mimir_room_probe__';
/** a script reads block.room */
export const scriptReadsRoom = (s: BlockScript): boolean => /\bblock\s*\.\s*room\b/.test(s.source);

/** what a script is given that reads the program, the project, the media or the library, or runs other scripts or
 *  code (docs/scripting-api.md, What a script is given): a run of a script that names one is only good where it ran */
const PROGRAM_READS = ['mem', 'files', 'addr', 'pad', 'word', 'setWord', 'cpu', 'disk', 'disks', 'tapes', 'cartridges', 'blocks', 'sid', 'library', 'loader', 'loaders',
  'sindri', 'debug', 'assembler', 'build', 'exporter', 'scripts', 'snapshot', 'gui'];
const READS_RE = new RegExp(`(?<![\\w.$])(?:${PROGRAM_READS.join('|')})(?![\\w$])`);

/** A script's code without its comments (// and /* *\/ in JavaScript, # in Python), its strings kept: a name in a
 *  string still counts, which only keeps a run from being used again. */
function codeOfScript(source: string, py: boolean): string {
  let out = '', q: string | null = null;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (q) {
      out += c;
      if (c === '\\') out += source[++i] ?? '';
      // (a quote ends its string, and a line one that is not a template)
      else if (c === q || (c === '\n' && q !== '`')) q = null;
      continue;
    }
    if (c === '"' || c === '\'' || (c === '`' && !py)) { q = c; out += c; continue; }
    if ((py && c === '#') || (!py && c === '/' && source[i + 1] === '/')) { while (i < source.length && source[i] !== '\n') i++; out += '\n'; continue; }
    if (!py && c === '/' && source[i + 1] === '*') { const e = source.indexOf('*/', i + 2); i = e < 0 ? source.length : e + 1; out += ' '; continue; }
    out += c;
  }
  return out;
}

/** a value made the same text whatever order its keys are in (bytes as a list) */
const canon = (v: unknown): unknown => (ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>)
  : Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon((v as Record<string, unknown>)[k])]))
  : v);

/**
 * A run of a script a block calls, as a key: two runs with the same key give the same outputs, as the block's
 * `@generated` sum says (its script and its inputs), with block.room. Null: the script names something it is given that
 * reads more than its inputs (the program's memory and labels, the project, the media, the library, other scripts),
 * so a run of it is only good for the program it ran in. Insert block's preview gives its run to the block it puts in
 * when their keys are one (a run with the block in the source is not made again).
 */
export function blockRunKey(script: Pick<BlockScript, 'source' | 'code'>, inputs: Readonly<Record<string, unknown>>, room: number | null): string | null {
  const py = script.code === 'py';
  if (READS_RE.test(codeOfScript(script.source, py))) return null;
  return JSON.stringify([script.code ?? 'js', script.source, room, canon(inputs)]);
}

/**
 * Where a block's lines are in the program and how many bytes they can be there: the sources assembled with a label
 * just above the block say where it starts; from there its own bytes, and those of the lines after it in its file
 * that follow on (they move with it), up to the next bytes that stay where they are (another part of the program),
 * else to $ffff. The bytes of the lines after it are taken off, and when its first output is graphics, those its .align
 * skips (a screen at a 1 KB boundary): `at` is where they start. Null: the sources do not assemble that far, or the
 * block is where nothing is assembled (a macro, an .if that is false).
 */
export function scriptBlockRoom(job: ScriptBlockJob, sources: { vfs: Vfs; main: string; args?: readonly string[] }): BlockRoom | null {
  const lang = job.world.lang, tass = langIs(lang) === '64tass';
  const lines = job.text.split(/\r?\n/), nl = /\r\n/.test(job.text) ? '\r\n' : '\n';
  const from = job.block ? job.block.line : Math.max(1, Math.min(job.at ?? lines.length + 1, lines.length + 1));
  const last = job.block ? job.block.last : from - 1;
  const next = [...lines];
  next.splice(from - 1, 0, tass ? ROOM_PROBE : `${ROOM_PROBE}:`);
  let c: AsmCheck;
  try { c = checkAsm({ ...sources.vfs, [job.file]: next.join(nl) }, sources.main, lang, { args: sources.args }); } catch { return null; }
  const name = c.names.has(ROOM_PROBE) ? ROOM_PROBE : [...c.names.keys()].find(k => k.endsWith(`.${ROOM_PROBE}`));
  const at = name == null ? undefined : c.names.get(name);
  if (at == null || !Number.isInteger(at) || at < 0 || at > 0xffff) return null;
  // (with the label above them, the block's lines are from + 1 to last + 1)
  const { written, lines: lineOf } = c.asm, fi = c.files.indexOf(job.file) + 1;
  let a = at, own = 0;
  while (fi > 0 && a < 0x10000 && written[a] && c.fileOf[a] === fi && lineOf[a] > from) { if (lineOf[a] <= last + 1) own++; a++; }
  let end = a;
  while (end < 0x10000 && !written[end]) end++;
  const bytes = end - at - (a - at - own);
  // (graphics first: the block's lines start with an .align, as Insert block writes them)
  // (scripts in series: the outputs are the last one's)
  const writer = job.then?.length ? job.then[job.then.length - 1].script : job.script;
  const first = scriptBlockSpec(writer.source, writer.code).outputs.find(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  const g = first?.type.kind === 'gfx' ? first.type : first?.type.kind === 'list' && first.type.of.kind === 'gfx' ? first.type.of : null;
  const align = g ? ASM_BLOCK_INFO[GFX_BLOCK[g.of]].align : 1, from0 = Math.ceil(at / align) * align;
  return { at: from0, bytes: Math.max(0, bytes - (from0 - at)) };
}

/* ---- a table of a curve as a block that calls the waveform script (Insert block → Table → A curve) ---- */

/** the name of the script a curve's block calls: the template `waveform` (script-templates-js.ts), a copy of it in
 *  the project */
export const WAVEFORM_SCRIPT = 'waveform';
/** the output the waveform script gives for each way the values are written */
const WAVE_OUT: Record<AsmDataAs, string> = { bytes: 'wave', words: 'words', lohi: 'lohi' };

/** A script is one a curve's block can call: it takes a shape, a count, the lowest and the highest value and the waves,
 *  and gives the table as bytes, words and low/high tables (the template, or a copy of it changed). */
export function waveformFits(script: BlockScript): boolean {
  const spec = scriptBlockSpec(script.source, script.code);
  if (spec.problems.length) return false;
  const inp = (n: string, k: BlockType['kind']) => spec.inputs.some(p => p.name === n && p.type.kind === k);
  const out = (n: string, test: (t: BlockType) => boolean) => spec.outputs.some(p => p.name === n && test(p.type));
  const nums = (t: BlockType, of: string[], lohi: boolean) => t.kind === 'list' && t.of.kind === 'num' && of.includes(t.of.of) && !!t.lohi === lohi;
  return inp('shape', 'text') && inp('count', 'num') && inp('low', 'num') && inp('high', 'num') && inp('waves', 'num')
    && out('wave', t => nums(t, ['byte', 'sbyte'], false)) && out('words', t => nums(t, ['word', 'sword'], false)) && out('lohi', t => nums(t, ['word', 'sword'], true));
}

/**
 * A curve's block: the waveform script's inputs as the block writes them (the shape, how many values, the lowest and
 * the highest, the waves), its output for the values `as` they are written under `label`, and what the script gives
 * for them (the curve's values as asmCurve works them out, which the script makes too): the block's lines can be shown
 * before the script runs. A curve that cannot be (asmCurve says why): `problem`.
 */
export function asmWaveformBlock(c: AsmCurve, as: AsmDataAs, label: string, lang: ScriptLang): { ins: Record<string, string>; outs: Record<string, string>; output: string; gives: ScriptBlockResult } | { problem: string } {
  const r = asmCurve(c, as, lang);
  if ('problem' in r) return r;
  const n = c.count, b = r.bytes, output = WAVE_OUT[as];
  const values = as === 'bytes' ? [...b] : as === 'words' ? Array.from({ length: n }, (_, i) => b[i * 2] | (b[i * 2 + 1] << 8)) : Array.from({ length: n }, (_, i) => b[i] | (b[n + i] << 8));
  return {
    ins: { shape: JSON.stringify(c.shape), count: String(n), low: String(c.low), high: String(c.high), waves: String(c.waves) },
    outs: { [output]: label }, output, gives: { outputs: { [output]: values } },
  };
}

/** a label for a new block's output: the output's name, with a number after it while the sources have that name */
export function scriptBlockLabel(world: BlockWorld, name: string, lohi: boolean, taken: ReadonlySet<string> = new Set()): string {
  const base = asmLabel(name) || 'table';
  const used = (n: string) => (lohi ? [`${n}_lo`, `${n}_hi`] : [n]).some(x => world.defs.has(x) || world.names.has(x) || taken.has(x));
  let n = base, i = 2;
  while (used(n)) n = `${base}_${i++}`;
  return n;
}

/* ---- a block copied (the Assembler's Copy…, spec 10.7): the same scripts and inputs, under labels of its own ---- */

/** the label a block goes by among its outputs' labels: the one the most others start with (bar, of bar_count and
 *  bar_lo), the first of them when none does */
function blockStem(labels: readonly string[]): string {
  const under = (l: string) => labels.filter(x => x.startsWith(`${l}_`)).length;
  return labels.reduce((best, l) => (under(l) > under(best) ? l : best), labels[0] ?? '');
}

/** the labels a copy named `name` gives the block's outputs: the block's own name changed to it (bar and bar_count to
 *  glow and glow_count), and one that does not start with that name put after the new one (size: glow_size) */
export function scriptBlockCopyLabels(block: Pick<AsmScriptBlock, 'outs'>, name: string): Record<string, string> {
  const stem = blockStem(block.outs.map(o => o.label));
  return Object.fromEntries(block.outs.map(o => [o.name, o.label === stem ? name : o.label.startsWith(`${stem}_`) ? name + o.label.slice(stem.length) : `${name}_${o.label}`]));
}

/** why a label cannot be a copy's: a name the sources have, or one a block not run yet is to write (null: it can) */
export function blockNameTaken(world: BlockWorld): (label: string) => string | null {
  const outs = new Map<string, AsmScriptBlock>();
  for (const b of asmScriptBlocks(world.files).blocks) for (const o of b.outs) if (!outs.has(o.label)) outs.set(o.label, b);
  return label => {
    const d = world.defs.get(label)?.[0] ?? outs.get(label);
    return d ? `the sources have the name ${label} already (${d.file} line ${d.line})` : null;
  };
}

/** the name offered for a copy of a block: its own with the next free number after it (sine: sine_2, sine_2: sine_3) */
export function scriptBlockCopyName(world: BlockWorld, block: Pick<AsmScriptBlock, 'outs'>): string {
  const stem = blockStem(block.outs.map(o => o.label)), m = /^(.*[^_\d])_(\d{1,6})$/.exec(stem), base = m ? m[1] : stem, taken = blockNameTaken(world);
  for (let i = m ? Number(m[2]) + 1 : 2; ; i++) {
    const name = `${base}_${i}`;
    if (!Object.values(scriptBlockCopyLabels(block, name)).some(l => [l, `${l}_lo`, `${l}_hi`].some(n => taken(n) || world.names.has(n)))) return name;
  }
}

/** What a copy of a block is to do: `job`, the block's own, made one for a new block right after it, its outputs under
 *  the labels `name` gives them. `problem`: why it cannot be copied under that name (known before its script runs). */
export function scriptBlockCopy(job: ScriptBlockJob, name: string): { job: ScriptBlockJob; problem: string | null } {
  const b = job.block;
  if (!b) return { job, problem: 'there is no block to copy' };
  const copy: ScriptBlockJob = { ...job, marks: scriptBlockMarks(job.text, b, job.outs), block: null, at: b.last + 1, outs: scriptBlockCopyLabels(b, name) };
  const say = (problem: string | null) => ({ job: copy, problem });
  if (b.end == null) return say('the block has no @endscript line, so where it ends is not known: write one first');
  if (!b.outs.length) return say('the block has no @out line, so the copy has no label to give the new name');
  if (!name) return say('give the copy a name');
  if (asmLabel(name) !== name) return say(`"${name}" is no label (letters, digits and _, not a digit first or a mnemonic)`);
  const taken = blockNameTaken(job.world);
  for (const l of Object.values(copy.outs)) { const t = taken(l); if (t) return say(t); }
  return say(scriptBlockPrepare(copy).problems[0] ?? null);
}
