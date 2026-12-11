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
import { asmBlockText, asmEncodingAt, asmLabel } from './asm-blocks';
import { asmNames } from './asm-names';
import { langIs } from './code-lang';
import { textBytes } from './c64/text';
import { h2, h4 } from './util/hex';
import {
  BLOCK_BYTES, BlockError, blockBytes, blockFromWritten, blockNumber, blockRead, blockTypeSize, blockValue, blockValueText, parseBlockWritten, scriptBlockSpec,
  type BlockPort, type BlockType, type ScriptBlockResult, type ScriptBlockSpec,
} from './script-block';

/* ---- the blocks in the sources ---- */

/** a script block in a source: its lines (from 1), the script it calls, the values it gives the script's inputs (as
 *  written), the labels its outputs get */
export interface AsmScriptBlock {
  file: string;
  /** the line of its `@script` */
  line: number;
  script: string;
  ins: { name: string; value: string; line: number }[];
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

const C = String.raw`^\s*(?:\/\/|;)\s*`;
const SCRIPT = new RegExp(`${C}@script\\b[ \\t]*(.*)$`), ENDS = new RegExp(`${C}@endscript\\b`);
const IN = new RegExp(`${C}@in\\b[ \\t]*(.*)$`), OUT = new RegExp(`${C}@out\\b[ \\t]*(.*)$`), GEN = new RegExp(`${C}@generated\\b[ \\t]*([0-9a-f]{8})?[ \\t]*([0-9a-f]{8})?`);
const NOTE = /^\s*(?:(?:\/\/|;).*)?$/;
/** the marks of the blocks' lines (asm-blocks.ts has `@block` and `@end`): a table ends before one */
const ANY_MARK = new RegExp(`${C}@(?:block|end|script|endscript|generated)\\b`);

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
        open = { file: f.path, line: n, script: name, ins: [], outs: [], made: null, head: n, end: null, last: n, loose: false };
        return;
      }
      if (ENDS.test(t)) { if (open) close(n); else warn(n, '@endscript without a @script before it'); return; }
      const i = IN.exec(t), o = i ? null : OUT.exec(t), g = i || o ? null : GEN.exec(t);
      if (!open) { if (i || o || g) warn(n, `@${i ? 'in' : o ? 'out' : 'generated'} outside a script block (a // @script line starts one)`); return; }
      const b = open as AsmScriptBlock;
      if (b.made) { if (i || o) warn(n, `@${i ? 'in' : 'out'} after the block's @generated line: it is not read (the block's values are above that line)`); return; }
      if (i) {
        const m = /^([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(i[1]);
        if (!m || !m[2]) warn(n, '@in: write @in name = value');
        else if (b.ins.some(x => x.name === m[1])) warn(n, `@in: ${m[1]} is given twice: the first one counts`);
        else b.ins.push({ name: m[1], value: m[2], line: n });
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
}

export function blockWorld(check: AsmCheck | null, files: readonly { path: string; text: string }[], lang: ScriptLang): BlockWorld {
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
    lang, files: sources, check, names, defs, where,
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
}

/** an input as a block has it: what was written for it, its value (and that in a few words), the table it was read
 *  from, or what is wrong with it */
export interface BlockInputInfo { name: string; type: string; comment: string; text: string; given: boolean; value?: unknown; shown?: string;
  /** a number that was worked out (255+23*2, STEPS*2) or is a name's: what it comes to, in decimal */
  calc?: string; from?: { label: string; at: number; bytes: number }; problem?: string }
export interface ScriptBlockPrepared {
  spec: ScriptBlockSpec;
  /** the inputs' values, as the script is given them */
  inputs: Record<string, unknown>;
  info: BlockInputInfo[];
  /** what keeps the block from running: nothing is run while there is any */
  problems: string[];
  /** the sum of the script and the inputs, which the block's `@generated` line keeps */
  sum: string;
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
  const { world: W, script, block } = job, spec = scriptBlockSpec(script.source, script.code);
  const problems: string[] = [], inputs: Record<string, unknown> = {}, info: BlockInputInfo[] = [];
  for (const p of spec.problems) problems.push(`the script "${script.name}", line ${p.line}: ${p.msg}`);
  if (!spec.outputs.length) problems.push(`the script "${script.name}" declares no output: a line // @out name: type in its code says what it gives`);
  for (const k of Object.keys(job.ins)) if (!spec.inputs.some(p => p.name === k)) problems.push(`the script has no input "${k}"${spec.inputs.length ? ` (it has ${spec.inputs.map(p => p.name).join(', ')})` : ''}`);
  // the block's own lines: no input reads what they write
  const own = block ? { file: block.file, from: block.line, to: block.last } : null;
  const byte = (a: number): number => {
    const c = W.check;
    if (!c || a < 0 || a > 0xffff || !c.asm.written[a]) throw new BlockError(`$${h4(a & 0xffff)} is no byte of the program`);
    if (own) { const l = W.where(a); if (l && l.file === own.file && l.line >= own.from && l.line <= own.to) throw new BlockError(`the byte at $${h4(a)} is written by the block itself (line ${l.line}): an input cannot be what the block makes`); }
    return c.asm.mem[a];
  };
  const one = (p: BlockPort): void => {
    const given = Object.prototype.hasOwnProperty.call(job.ins, p.name) && job.ins[p.name].trim() !== '';
    const text = given ? job.ins[p.name].trim() : p.default ?? '';
    const row: BlockInputInfo = { name: p.name, type: p.typeText, comment: p.comment, text, given };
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
      problems.push(`the input ${row.problem}`);
    }
  };
  // (the numbers first: a series' count may be one of them; shown in the order they are declared)
  for (const p of spec.inputs) if (p.type.kind === 'num') one(p);
  for (const p of spec.inputs) if (p.type.kind !== 'num') one(p);
  info.sort((a, b) => spec.inputs.findIndex(p => p.name === a.name) - spec.inputs.findIndex(p => p.name === b.name));

  // the outputs' labels: ones the assemblers take, each once, free in the sources
  const outs = spec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  for (const k of Object.keys(job.outs)) if (!spec.outputs.some(p => p.name === k)) problems.push(`the script has no output "${k}"${spec.outputs.length ? ` (it has ${spec.outputs.map(p => p.name).join(', ')})` : ''}`);
  if (spec.outputs.length && !outs.length) problems.push('no output is written: give one a label');
  const taken = new Set<string>();
  for (const p of outs) {
    const label = job.outs[p.name].trim();
    if (!label || asmLabel(label) !== label) { problems.push(`the output ${p.name}: "${label}" is no label (letters, digits and _, not a digit first or a mnemonic)`); continue; }
    for (const n of outputLabels(p.type, label)) {
      if (taken.has(n)) { problems.push(`the output ${p.name}: the label ${n} is another output's too`); continue; }
      taken.add(n);
      const d = (W.defs.get(n) ?? []).find(x => !(own && x.file === own.file && x.line >= own.from && x.line <= own.to));
      if (d) problems.push(`the output ${p.name}: the sources have the name ${n} already (${d.file} line ${d.line})`);
    }
  }
  const sumOf = sum(JSON.stringify([script.source, script.code ?? '', langIs(W.lang), spec.inputs.map(p => [p.name, inputs[p.name] ?? null]), outs.map(p => [p.name, job.outs[p.name].trim()])]));
  return { spec, inputs, info, problems, sum: sumOf };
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

interface OutputText { lines: string[]; what: string; expect: { label: string; bytes: Uint8Array }[]; constant?: { label: string; value: number }; bytes: number }

/** An output's lines: a block of its kind with its label (a number: a constant), and the bytes its label is to have. */
function outputText(p: BlockPort, value: unknown, label: string, lang: ScriptLang, counts: Readonly<Record<string, unknown>>, encBefore: string): OutputText {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//', t = p.type;
  const said = oneLine(`${p.name}: ${p.typeText}${p.comment ? ` · ${p.comment}` : ''}`);
  const cmt = (line: string, note: string) => `${line.padEnd(Math.max(tass ? 40 : 48, line.length + 2))}${cm} ${note}`;
  const strip = (s: string) => s.replace(/\n$/, '').split('\n');
  if (t.kind === 'num' && t.of === 'number') {
    const v = value as number, text = Number.isInteger(v) && v >= 0 && v <= 0xffff ? `$${v > 0xff ? h4(v) : h2(v)}` : String(v);
    return { lines: [cmt(tass ? `${label} = ${text}` : `.const ${label} = ${text}`, said)], what: `the constant ${label} = ${text}`, expect: [], constant: { label, value: v }, bytes: 0 };
  }
  const bytes = blockBytes(t, value, counts);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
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
    const b = asmBlockText({ kind: 'data', lang, name: label, bytes: new Uint8Array(0), at: null, as: lohi ? 'lohi' : two ? 'words' : 'bytes', values: nums.list.map(v => fmtNum(nums.of, v)), note: said });
    const n = nums.list.length;
    return {
      lines: strip(b.text), what: lohi ? `two tables of ${plural(n, 'byte')}` : two ? `${plural(n, 'word')}, ${plural(bytes.length, 'byte')}` : plural(n, 'byte'),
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
  return { lines, what, expect: [{ label, bytes }], bytes: bytes.length };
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
  bytes: number;
  lines: number;
  /** how the sources were checked with the block in them (null: they were not) */
  verified: string | null;
  /** the lines the block had were changed by hand since Mimir wrote them (or were never Mimir's): they go */
  edited: boolean;
  /** the inputs as the sources with the block in them give them, when they are others than the script was run with
   *  (the program did not assemble before the block was in it, or a table moved): the script run again with these,
   *  and its outputs finished with them, settles it */
  again?: ScriptBlockPrepared;
}

/** how a script block's head is written: the script's name, the inputs given, the outputs' labels */
function headLines(job: ScriptBlockJob, spec: ScriptBlockSpec, cm: string): string[] {
  const ins = spec.inputs.filter(p => (job.ins[p.name] ?? '').trim() !== ''), outs = spec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  const w = Math.max(0, ...ins.map(p => p.name.length), ...outs.map(p => p.name.length));
  const name = /^[\w.-]+$/.test(job.script.name) ? job.script.name : `"${job.script.name}"`;
  return [`${cm} @script ${name}`, ...ins.map(p => `${cm} @in  ${p.name.padEnd(w)} = ${oneLine(job.ins[p.name])}`), ...outs.map(p => `${cm} @out ${p.name.padEnd(w)} = ${job.outs[p.name].trim()}`)];
}

/**
 * A run's outputs made the block's lines, and the sources checked with them in: `run` is what the script gave (null:
 * it gave nothing, `runProblem` says why). `sources` is everything the check reads (the sources' texts as they are
 * now, the data they load, what they import from outside), `main` the main file, `args` the assembler's arguments.
 */
export function scriptBlockFinish(job: ScriptBlockJob, prep: ScriptBlockPrepared, run: ScriptBlockResult | null, sources: { vfs: Vfs; main: string; args?: readonly string[] }, runProblem?: string | null): ScriptBlockPlan {
  const { world: W, block } = job, lang = W.lang, cm = langIs(lang) === '64tass' ? ';' : '//';
  const problems = [...prep.problems], warnings: string[] = [];
  const srcLines = job.text.split(/\r?\n/), nl = /\r\n/.test(job.text) ? '\r\n' : '\n';
  const at = block ? block.line : Math.max(1, Math.min(job.at ?? srcLines.length + 1, srcLines.length + 1));
  const plan: ScriptBlockPlan = { ok: false, problems, warnings, text: '', edit: block ? { from: block.line, to: block.last } : null, at, newText: job.text, outputs: [], bytes: 0, lines: 0, verified: null, edited: false };
  if (block) plan.edited = scriptBlockEdited(job.text, block);
  if (runProblem) problems.push(runProblem);
  if (problems.length || !run) { if (!problems.length) problems.push('the script gave nothing'); return plan; }

  // each output's lines
  const outs = prep.spec.outputs.filter(p => Object.prototype.hasOwnProperty.call(job.outs, p.name));
  const encBefore = asmEncodingAt(job.text, at, lang), body: string[] = [], written: OutputText[] = [];
  for (const p of outs) {
    if (!(p.name in run.outputs)) { problems.push(`the script gave no output ${p.name}: block.output("${p.name}", …) gives it`); continue; }
    try {
      const value = blockValue(p.type, run.outputs[p.name], p.name, prep.inputs);
      const o = outputText(p, value, job.outs[p.name].trim(), lang, prep.inputs, encBefore);
      written.push(o); body.push(...o.lines);
      plan.outputs.push({ name: p.name, label: job.outs[p.name].trim(), type: p.typeText, what: o.what });
      plan.bytes += o.bytes;
    } catch (e) { if (!(e instanceof BlockError)) throw e; problems.push(`the output ${e.message.startsWith(p.name) ? e.message : `${p.name}: ${e.message}`}`); }
  }
  for (const k of Object.keys(run.outputs)) if (!outs.some(p => p.name === k) && prep.spec.outputs.some(p => p.name === k)) warnings.push(`the script's output ${k} is not written: the block gives it no label`);
  if (plan.bytes > BLOCK_BYTES) problems.push(`the outputs are ${plan.bytes} bytes together: ${BLOCK_BYTES} at most`);
  if (body.length > BLOCK_LINES) problems.push(`the outputs are ${body.length} lines: ${BLOCK_LINES} at most`);
  if (problems.length) return plan;

  const gen = `${cm} @generated ${bodySum(body)} ${prep.sum} - Mimir wrote the lines down to @endscript from the script: run the block again in place of changing them`;
  const all = [...headLines(job, prep.spec, cm), gen, ...body, `${cm} @endscript`];
  plan.text = `${all.join('\n')}\n`; plan.lines = all.length;
  const next = [...srcLines];
  if (block) next.splice(block.line - 1, block.last - block.line + 1, ...all); else next.splice(at - 1, 0, ...all);
  plan.newText = next.join(nl);

  // the sources assembled with the block in them: they still assemble, each label has the script's bytes, and the
  // inputs read as they did
  let trial: AsmCheck | null = null;
  try { trial = checkAsm({ ...sources.vfs, [job.file]: plan.newText }, sources.main, lang, { args: sources.args }); } catch (e) { problems.push(`the sources could not be checked with the block in them: ${e instanceof Error ? e.message : String(e)}`); }
  if (trial && !trial.ok) {
    const first = trial.problems[0], said = first ? `${first.file}${first.line ? ` line ${first.line}` : ''}: ${first.msg}` : 'no program';
    if (!W.check || W.check.ok) problems.push(`with the block in them the sources do not assemble (${said}): nothing is written`);
    else warnings.push(`the sources do not assemble (${said}), with the block or without it: its tables could not be checked in the program`);
  } else if (trial) {
    const bad: string[] = [];
    for (const o of written) {
      for (const x of o.expect) {
        const a = trial.names.get(x.label);
        if (a == null || a < 0 || a + x.bytes.length > 0x10000) { bad.push(`the label ${x.label} is not in the program`); continue; }
        const k = x.bytes.findIndex((b, i) => !trial!.asm.written[a + i] || trial!.asm.mem[a + i] !== b);
        if (k >= 0) bad.push(`${x.label}: the byte at ${x.label}+${k} is ${trial.asm.written[a + k] ? `$${h2(trial.asm.mem[a + k])}` : 'not there'} in the program and $${h2(x.bytes[k])} from the script`);
      }
      if (o.constant && Number.isInteger(o.constant.value) && trial.names.get(o.constant.label) !== o.constant.value) bad.push(`the constant ${o.constant.label} is ${String(trial.names.get(o.constant.label))} in the program and ${o.constant.value} from the script`);
    }
    for (const b of bad.slice(0, 4)) problems.push(`the lines do not make what the script gave (${b}): nothing is written`);
    if (!bad.length) {
      // the inputs once more, from the sources with the block in them
      const files = W.files.map(f => (f.path === job.file ? { path: f.path, text: plan.newText } : f));
      const nextBlock = asmScriptBlocks([{ path: job.file, text: plan.newText }]).blocks.find(b => b.line === at) ?? null;
      const again = scriptBlockPrepare({ ...job, world: blockWorld(trial, files, lang), text: plan.newText, block: nextBlock });
      if (again.problems.length) problems.push(`with the block in the source its inputs cannot be read (${again.problems[0]})`);
      else if (again.sum !== prep.sum) plan.again = again;
      else {
        const tables = written.filter(o => o.expect.length).length, consts = written.filter(o => o.constant).length;
        plan.verified = `with the block in them the sources assemble (${trial.bytes} bytes), and ${[tables === 1 ? 'the table holds' : tables ? 'the tables hold' : '', consts === 1 ? 'the constant is' : consts ? 'the constants are' : ''].filter(Boolean).join(' and ')} what the script gave`;
      }
    }
  }
  plan.ok = !problems.length && !plan.again;
  return plan;
}

/* ---- how the blocks of the sources stand ---- */

/** how a block stands: `new` not run yet, `ok` as its script and inputs make it, `stale` its script or an input has
 *  changed since it was run, `edited` its lines were changed by hand, `broken` it cannot run as it is (`msg` why),
 *  `unknown` the program does not assemble, so its inputs cannot be read */
export type ScriptBlockState = 'new' | 'ok' | 'stale' | 'edited' | 'broken' | 'unknown';
export interface ScriptBlockStatus { block: AsmScriptBlock; state: ScriptBlockState; msg: string; script: BlockScript | null }

/** the job of a block as the source has it */
export function scriptBlockJob(world: BlockWorld, block: AsmScriptBlock, script: BlockScript): ScriptBlockJob {
  return { world, file: block.file, text: world.files.find(f => f.path === block.file)?.text ?? '', block, script, ins: Object.fromEntries(block.ins.map(i => [i.name, i.value])), outs: Object.fromEntries(block.outs.map(o => [o.name, o.label])) };
}

/** How each script block of the sources stands (`script`: the script of a name, null when there is none). */
export function scriptBlockStates(world: BlockWorld, blocks: readonly AsmScriptBlock[], script: (name: string) => BlockScript | null): ScriptBlockStatus[] {
  return blocks.map((block): ScriptBlockStatus => {
    const s = block.script ? script(block.script) : null;
    if (!s) return { block, state: 'broken', msg: block.script ? `no script is called "${block.script}" (JavaScript or Python, in the project or the library)` : 'the block names no script', script: null };
    const text = world.files.find(f => f.path === block.file)?.text ?? '';
    const edited = scriptBlockEdited(text, block);
    if (block.end == null) return { block, state: 'broken', msg: 'the block has no @endscript', script: s };
    let prep: ScriptBlockPrepared;
    try { prep = scriptBlockPrepare(scriptBlockJob(world, block, s)); } catch (e) { return { block, state: 'broken', msg: e instanceof Error ? e.message : String(e), script: s }; }
    if (prep.problems.length) {
      // (a program that does not assemble has no tables to read: nothing is said of the block until it does)
      if (world.check && !world.check.ok && prep.spec.problems.length === 0) return { block, state: 'unknown', msg: 'the program does not assemble: the block\'s inputs cannot be read', script: s };
      return { block, state: 'broken', msg: prep.problems[0], script: s };
    }
    if (edited) return { block, state: 'edited', msg: block.made ? 'its lines were changed by hand since the script wrote them: running it writes them again' : 'it has lines the script did not write: running it writes over them', script: s };
    if (!block.made) return { block, state: 'new', msg: 'it has not been run yet', script: s };
    if (world.check && !world.check.ok) return { block, state: 'unknown', msg: 'the program does not assemble: whether the block is as its inputs make it cannot be told', script: s };
    if (block.made.inputs !== prep.sum) return { block, state: 'stale', msg: `the script "${s.name}" or an input of the block has changed since it was run: run it again`, script: s };
    return { block, state: 'ok', msg: 'as its script and its inputs make it', script: s };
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
export async function scriptBlockRun(job: ScriptBlockJob, sources: { vfs: Vfs; main: string; args?: readonly string[] }, run: (inputs: Record<string, unknown>, prep: ScriptBlockPrepared) => Promise<ScriptBlockRan> | ScriptBlockRan): Promise<{ plan: ScriptBlockPlan; prep: ScriptBlockPrepared; runs: number }> {
  let prep = scriptBlockPrepare(job), runs = 0;
  for (;;) {
    if (prep.problems.length) return { plan: scriptBlockFinish(job, prep, null, sources), prep, runs };
    const r = await run(prep.inputs, prep);
    runs++;
    const plan = scriptBlockFinish(job, prep, r.block ?? null, sources, r.problem ?? null);
    if (!plan.again) return { plan, prep, runs };
    if (runs >= 3) {
      plan.problems.push('the block does not settle: with its tables in the source its inputs read other values each time (an input reads what the block\'s own tables move or make)');
      return { plan, prep, runs };
    }
    prep = plan.again;
  }
}

/** a label for a new block's output: the output's name, with a number after it while the sources have that name */
export function scriptBlockLabel(world: BlockWorld, name: string, lohi: boolean, taken: ReadonlySet<string> = new Set()): string {
  const base = asmLabel(name) || 'table';
  const used = (n: string) => (lohi ? [`${n}_lo`, `${n}_hi`] : [n]).some(x => world.defs.has(x) || world.names.has(x) || taken.has(x));
  let n = base, i = 2;
  while (used(n)) n = `${base}_${i++}`;
  return n;
}
