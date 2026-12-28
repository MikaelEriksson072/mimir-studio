/* =====================================================================
 * A block that is no graphics made by a script (spec 10.7, Skript för alla blocktyper): the Inspector's Script for
 * music, data, a table, text, words and a fill, as asm-gfx-scripts.ts has it for graphics. The block becomes a script
 * block whose output is its bytes under its own label, and its mark stays what it was (music with its init and play).
 *
 * What the block had goes to the script as its input `data` (asm-made-kinds.ts dataSource), and is kept in the source,
 * so that each run starts from it and not from what the last run made:
 *
 *     // @script table_script
 *     // @in  data = speeds_base               the block's data, before the script
 *     // @out data = speeds
 *     // @generated …
 *     // @block table
 *     speeds:
 *             .byte …                           what the script made of it
 *     // @end
 *     // @endscript
 *
 *     // @block table
 *     speeds_base:                             the block's lines as they were, after it: they can be changed there
 *             .byte 1, 2, 3, 4
 *     // @end
 *
 * The copy is after the block, so the block stays where it is (music has to), or at the end of the file when there is no
 * room there; when it fits nowhere, and is small, its values are written in the block's `@in` line.
 * ===================================================================== */
import type { ScriptCode, TextEncoding, Vfs } from './types';
import { langIs } from './code-lang';
import { asmBlockMarks, type AsmBlockMark } from './asm-blocks';
import { asmLineSpans, checkAsm, type AsmCheck } from './asm-project';
import { asmNames } from './asm-names';
import { asmGfxSeries, asmGfxSwitch, gfxBlockOuts, labelAt, labelOf, type AsmGfxStep, type AsmGfxWrap } from './asm-gfx-scripts';
import { ASM_MADE_OF, dataSource, isBlockGfx, madeOutputs, noneMade, type AsmDataKind } from './asm-made-kinds';
import { asmScriptBlocks, blockWorld, scriptBlockHeadLines, scriptBlockJob, scriptBlockLabel, scriptBlockRun, type AsmScriptBlock, type BlockRunner, type BlockScript, type BlockWorld, type ScriptBlockJob } from './asm-script-blocks';
import { blockBytes, blockRead, blockTypeSize, parseBlockType, scriptBlockSpec, type BlockPort, type BlockType } from './script-block';
import type { ScriptTemplate } from './script-templates';
import { h2, h4 } from './util/hex';

/** everything the check reads, as scriptBlockRun has it */
export interface AsmDataSources { vfs: Vfs; main: string; args?: readonly string[] }

/** a block's data kept for its script: as a block of its own (`lines` put before line `at` of the source, one past the
 *  last at its end; its label `label`), or written out in the block's head (`lines` empty). `value`: what the script's
 *  input is given */
export interface AsmDataKept { value: string; label: string | null; at: number; lines: string[]; bytes: number }
/** a block that is no graphics with a script in front of it; `kept` is the label of the data's copy, `data` how the data
 *  is kept (null: the script takes none), and `text` has both the script block and the copy */
export interface AsmDataWrap extends AsmGfxWrap { data: AsmDataKept | null }

/** the most bytes that are written out in a block's `@in` line */
const WRITTEN_MAX = 1024;

/** the bytes some lines of a file write, one after another; null: none, or not in one run */
function bytesOf(check: AsmCheck | null, file: string, from: number, to: number): { at: number; bytes: Uint8Array; code: boolean } | null {
  const spans = check ? asmLineSpans(check).get(file) : null;
  if (!check || !spans) return null;
  let start = Infinity, end = -1;
  for (let l = from; l <= to; l++) { const s = spans.get(l); if (s) { start = Math.min(start, s.start); end = Math.max(end, s.end); } }
  if (end < 0) return null;
  let code = false;
  for (let a = start; a < end; a++) {
    if (!check.asm.written[a] || check.files[check.fileOf[a] - 1] !== file || check.asm.lines[a] < from || check.asm.lines[a] > to) return null;
    if (check.asm.ops[a]) code = true;
  }
  return { at: start, bytes: check.asm.mem.slice(start, end), code };
}

/** a value of a type as it is written in an `@in` line (null: it has no such writing that reads back the same) */
function written(t: BlockType, v: unknown): string | null {
  if (t.kind === 'text') { const s = v as string; return /^[\x20-\x7e]*$/.test(s) ? JSON.stringify(s) : null; }
  if (t.kind === 'num') return `${(v as number) < 0 ? '-' : ''}$${t.of === 'word' || t.of === 'sword' ? h4(Math.abs(v as number)) : h2(Math.abs(Number(v)))}`;
  if (t.kind !== 'list') return null;
  const all = (v as unknown[]).map(x => written(t.of, x));
  return all.every(x => x != null) ? `[${all.join(', ')}]` : null;
}

/**
 * A block's data kept in the source for the input `src` of its script: the lines `from`-`to` of `text` (its mark `mark`
 * among them), with their label `label` (null: none) called `<name>_base`, put after line `after`, else at the end of
 * the file, where the program still assembles and the input can read all of it; else, for at most a kilobyte, written
 * out. `check`: the program as `text` makes it. `problem`: why it cannot be kept.
 */
export function asmDataKeep(text: string, file: string, own: { from: number; to: number; mark: AsmBlockMark; label: string | null; name: string }, after: number, src: BlockPort, world: BlockWorld, sources: AsmDataSources, check: AsmCheck | null, taken: ReadonlySet<string> = new Set()): AsmDataKept | { problem: string } | null {
  const { mark, label, name } = own, tass = langIs(world.lang) === '64tass', cm = tass ? ';' : '//';
  if (!check || !check.ok) { const p = check?.problems[0]; return { problem: `the program does not assemble${p ? ` (${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg})` : ''}, so the block's data cannot be read for the script's input ${src.name}` }; }
  const had = bytesOf(check, file, mark.line, mark.end);
  if (!had) {
    const none = !Array.from({ length: mark.end - mark.line }, (_, k) => mark.line + k).some(l => asmLineSpans(check).get(file)?.get(l));
    return none ? null : { problem: `the block's lines do not write their bytes one after another (a * =, a macro or a loop among them), so they cannot be given to the script's input ${src.name}` };
  }
  const lines = text.split(/\r?\n/), nl = /\r\n/.test(text) ? '\r\n' : '\n', n = had.bytes.length;
  const to = scriptBlockLabel(world, `${name}_base`, false, taken);
  let why = '';
  // the lines as a block of their own: one label, the rest taken away. Lines that define other names (a constant, a
  // variable) cannot be there twice
  const src0 = lines.slice(own.from - 1, own.to), others = asmNames(src0.join('\n'), world.lang).filter(x => x.def && x.how !== 'label');
  if (!others.length) {
    const copy: string[] = [];
    let named = false;
    for (const t of src0) {
      const l = labelOf(t) ?? labelAt(t), isMark = /^\s*(?:\/\/|;)\s*@block\b/.test(t);
      if (l && l === label && !named) { copy.push(t.replace(new RegExp(`^(\\s*)${l}(?=:|\\s|$)`), (_m, sp: string) => sp + to)); named = true; }
      else if (l) { if (labelOf(t) == null) copy.push(t.replace(new RegExp(`^(\\s*)${l}:?`), m => ' '.repeat(m.length))); }
      // (a copy of music is no tune: its init and play are the block's)
      else copy.push(isMark && mark.kind === 'music' ? `${cm} @block data` : t);
      if (isMark && !label) { copy.push(tass ? to : `${to}:`); named = true; }
    }
    const one = src.type.kind === 'list' ? blockTypeSize(src.type.of) : null;
    let end = lines.length + 1;
    while (end > 1 && !lines[end - 2].trim()) end--;
    for (const at of after + 1 >= end ? [after + 1] : [after + 1, end]) {
      const put = ['', ...copy, ...(lines[at - 1]?.trim() ? [''] : [])];
      const next = [...lines.slice(0, at - 1), ...put, ...lines.slice(at - 1)].join(nl);
      let c: AsmCheck;
      try { c = checkAsm({ ...sources.vfs, [file]: next }, sources.main, world.lang, { args: sources.args }); } catch { continue; }
      if (!c.ok) { why ||= c.problems[0]?.msg ?? ''; continue; }
      // (inside a scope the name is the scope's: main.speeds_base)
      const names = [...c.names.keys()].filter(k => k === to || k.endsWith(`.${to}`)), full = names.includes(to) ? to : names.length === 1 ? names[0] : null, a = full == null ? null : c.names.get(full)!;
      if (full == null || a == null) continue;
      const files = world.files.map(f => (f.path === file ? { path: f.path, text: next } : f));
      const size = blockWorld(c, files, world.lang).end(a) - a;
      // (where the table seems to end before its bytes do, as at an instruction among them, how many it has is said)
      if (size !== n && !(one && n % one === 0)) continue;
      return { value: size === n ? full : `${full}[${n / one!}]`, label: to, at, lines: put, bytes: n };
    }
  }
  if (n <= WRITTEN_MAX) {
    try {
      const v = blockRead(src.type, a => had.bytes[a] ?? 0, 0, n).value, s = written(src.type, v);
      if (s) return { value: s, label: null, at: after + 1, lines: [], bytes: n };
    } catch { /* (its type does not read them: said when the script runs with a copy, here there is none) */ }
  }
  return { problem: `the script's input ${src.name} takes the block's data, and there is no place for a copy of its ${n} bytes, after the block or at the end of ${file}${why ? ` (${why})` : ''}: make room for it, or give the script another table as ${src.name}` };
}

/** the block a mark is, for a script that is to make it: its lines with a label above them, and that label or the first
 *  among them */
function ownLines(lines: readonly string[], mark: AsmBlockMark): { from: number; label: string | null } {
  const above = mark.line > 1 ? labelOf(lines[mark.line - 2]) : null;
  if (above) return { from: mark.line - 1, label: above };
  for (let l = mark.line + 1; l < mark.end; l++) { const x = labelAt(lines[l - 1]); if (x) return { from: mark.line, label: x }; }
  return { from: mark.line, label: null };
}

/** a name for music with no label, of a .sid Kick Assembler reads (`.fill tune.size, tune.getData(i)`): tune_data */
function sidName(lines: readonly string[], mark: AsmBlockMark): string | null {
  const m = /([A-Za-z_]\w*)\.getData\s*\(/.exec(lines.slice(mark.line, mark.end).join('\n'));
  return m ? `${m[1]}_data` : null;
}

/**
 * The block that is no graphics marked on line `markLine` of a source put in a script block that calls `script`, as
 * asmGfxWrap does it for graphics: the output that makes the block's data gets its label (a new one when it has none),
 * the script's constants the label with their name after it, and the input that takes the block's data (dataSource) is
 * given it, kept as asmDataKeep says; an input `given` a value keeps that. Nothing is run. `problem`: the block cannot
 * have the script.
 */
export function asmDataWrap(text: string, file: string, markLine: number, script: BlockScript, world: BlockWorld, sources: AsmDataSources, given: Readonly<Record<string, string>> = {}): AsmDataWrap | { problem: string } {
  const lines = text.split(/\r?\n/), nl = /\r\n/.test(text) ? '\r\n' : '\n', cm = langIs(world.lang) === '64tass' ? ';' : '//';
  const mark = asmBlockMarks([{ path: file, text }]).marks.find(m => m.line === markLine), kind = mark ? ASM_MADE_OF[mark.kind] : undefined;
  if (!mark || !kind || isBlockGfx(kind)) return { problem: `${file} line ${markLine} is no mark of music, data, a table, text, words or a fill` };
  if (mark.end > lines.length || !/^\s*(?:\/\/|;)\s*@end\b/.test(lines[mark.end - 1] ?? '')) return { problem: `the block on ${file} line ${markLine} has no ${cm} @end: put one after its last line, so that it is known which lines the script makes` };
  const inside = asmScriptBlocks([{ path: file, text }]).blocks.find(b => markLine >= b.line && markLine <= b.last);
  if (inside) return { problem: `the block is in the script block of ${inside.script || 'no script'} (line ${inside.line}) already` };
  const spec = scriptBlockSpec(script.source, script.code), output = madeOutputs(spec, kind)[0];
  if (!output) return { problem: noneMade(script, kind) };
  const own = ownLines(lines, mark), label = own.label ?? scriptBlockLabel(world, sidName(lines, mark) ?? output.name, false);
  const outs = gfxBlockOuts(spec, output, label, world, new Set(), { had: [] });
  const ins: Record<string, string> = {}, src = dataSource(spec);
  for (const p of spec.inputs) { const v = given[p.name]?.trim(); if (v) ins[p.name] = v; }
  let data: AsmDataKept | null = null;
  if (src && !(src.name in ins)) {
    const k = asmDataKeep(text, file, { ...own, to: mark.end, mark, name: label }, mark.end, src, world, sources, world.check, new Set([label, ...Object.values(outs)]));
    if (k && 'problem' in k) return k;
    data = k;
    if (k) ins[src.name] = k.value;
  }
  const head = scriptBlockHeadLines({ world, script, ins, outs });
  const next = [...lines.slice(0, own.from - 1), ...head, ...lines.slice(own.from - 1, mark.end), `${cm} @endscript`, ...lines.slice(mark.end)];
  // (the copy is past the block: head and @endscript lines further down)
  if (data?.lines.length) next.splice(data.at - 1 + head.length + 1, 0, ...data.lines);
  const wrapped = next.join(nl), block = asmScriptBlocks([{ path: file, text: wrapped }]).blocks.find(b => b.line === own.from);
  if (!block) return { problem: 'the script block could not be read back' };
  return { text: wrapped, from: own.from, to: mark.end, block, output: output.name, label, outs, base: [], after: null, kept: data?.label ?? null, ins, data };
}

/**
 * A script block that is no graphics given another script (asmGfxSwitch): the new one gets the data the one before it
 * had. When that one took none (a sine), what the block has now is kept for the new one as asmDataWrap keeps it:
 * `text` is the source with it (the block's own lines are where they were), `data` how. `markLine`: its mark.
 */
export function asmDataSwitch(text: string, block: AsmScriptBlock, markLine: number, kind: AsmDataKind, script: BlockScript, old: BlockScript | null, world: BlockWorld, sources: AsmDataSources): { outs: Record<string, string>; label: string; ins: Record<string, string>; text: string; data: AsmDataKept | null } | { problem: string } {
  const r = asmGfxSwitch(block, world, script, kind, old);
  if ('problem' in r) return r;
  const src = dataSource(scriptBlockSpec(script.source, script.code)), mark = asmBlockMarks([{ path: block.file, text }]).marks.find(m => m.line === markLine);
  if (!src || src.name in r.ins || !mark) return { ...r, text, data: null };
  const lines = text.split(/\r?\n/), k = asmDataKeep(text, block.file, { ...ownLines(lines, mark), to: mark.end, mark, name: r.label }, block.last, src, world, sources, world.check, new Set(Object.values(r.outs)));
  if (!k) return { ...r, text, data: null };
  if ('problem' in k) return k;
  const next = [...lines.slice(0, k.at - 1), ...k.lines, ...lines.slice(k.at - 1)];
  return { ...r, ins: { ...r.ins, [src.name]: k.value }, text: next.join(/\r\n/.test(text) ? '\r\n' : '\n'), data: k };
}

/* ---- a block that goes in with a script (Insert block's Script): what it will be, before it is in the source ---- */

/** a new block with its scripts in a copy of the source: the job that makes its lines, what it is run in, how its own
 *  data is kept, and the name of the output that is the block (the last script's) */
export interface AsmDataPut { job: ScriptBlockJob; sources: AsmDataSources; data: AsmDataKept | null; output: string; label: string }

/**
 * A block that is no graphics and is not in the source yet, put in a copy of it with its scripts, as Insert block puts
 * it in and the Inspector's Script then gives it the script (asmDataWrap, asmGfxSeries): `lines` (its mark among them)
 * before line `at` of `text`, an empty line between it and lines with text; `given` the first script's inputs,
 * `more` the scripts after it in series. `sources`: with the file the block imports, when it is one that is not there
 * yet. `problem`: the block cannot have them.
 */
export function asmDataPut(into: { text: string; file: string; at: number; lines: string }, script: BlockScript, world: BlockWorld, sources: AsmDataSources, given: Readonly<Record<string, string>> = {}, more: readonly AsmGfxStep[] = []): AsmDataPut | { problem: string } {
  const { file } = into, all = into.text.split(/\r?\n/), nl = /\r\n/.test(into.text) ? '\r\n' : '\n', own = into.lines.replace(/\r?\n$/, '').split(/\r?\n/);
  const at = Math.max(1, Math.min(into.at, all.length)), before = at > 1 && all[at - 2].trim() ? [''] : [], after = all[at - 1].trim() ? [''] : [];
  const k = own.findIndex(l => /^\s*(?:\/\/|;)\s*@block\b/.test(l));
  if (k < 0) return { problem: 'the block has no mark' };
  const text = [...all.slice(0, at - 1), ...before, ...own, ...after, ...all.slice(at - 1)].join(nl);
  /** the program with the source as it is with the block, and with the script block's lines round it */
  const make = (text: string) => {
    const vfs = { ...sources.vfs, [file]: text }, files = world.files.map(f => (f.path === file ? { path: file, text } : f));
    let check: AsmCheck | null = null;
    try { check = checkAsm(vfs, sources.main, world.lang, { args: sources.args }); } catch { /* (said as one that does not assemble) */ }
    return { vfs, world: blockWorld(check, files, world.lang, world.format) };
  };
  const plain = make(text), w = asmDataWrap(text, file, at + before.length + k, script, plain.world, { ...sources, vfs: plain.vfs }, given);
  if ('problem' in w) return w;
  const put = make(w.text);
  let job = scriptBlockJob(put.world, w.block, script), label = w.label, output = w.output;
  if (more.length) {
    const c = asmGfxSeries(w.block, put.world, ASM_MADE_OF[asmBlockMarks([{ path: file, text }]).marks.find(m => m.line === at + before.length + k)!.kind]!, [{ script, ins: job.ins }, ...more], script);
    if ('problem' in c) return c;
    job = { ...job, ins: c.ins, outs: c.outs, then: c.then };
    label = c.label;
    output = Object.keys(c.outs).find(n => c.outs[n] === c.label) ?? output;
  }
  return { job, sources: { ...sources, vfs: put.vfs }, data: w.data, output, label };
}

/** what a block's scripts make of it: its lines (the mark to its @end), and their bytes */
export interface AsmDataGives { lines: string[]; bytes: Uint8Array; type: BlockType }
/** The scripts of a block put in so (asmDataPut) run, and what they make of it; nothing is written. `problem`: why the
 *  block would keep its own lines. */
export async function asmDataGives(put: AsmDataPut, run: BlockRunner): Promise<AsmDataGives | { problem: string }> {
  let got: { value: unknown; inputs: Record<string, unknown> } | null = null;
  const { plan } = await scriptBlockRun(put.job, put.sources, async (inputs, prep, step) => {
    const r = await run(inputs, prep, step);
    if (step.index === step.of - 1) got = r.block ? { value: r.block.outputs[put.output], inputs } : null;
    return r;
  });
  if (!plan.ok) return { problem: plan.problems[0] ?? 'it could not be run' };
  const last = put.job.then?.length ? put.job.then[put.job.then.length - 1].script : put.job.script, port = scriptBlockSpec(last.source, last.code).outputs.find(p => p.name === put.output);
  const all = plan.text.split(/\r?\n/), label = all.findIndex(l => labelAt(l) === put.label || labelOf(l) === put.label);
  const g = got as { value: unknown; inputs: Record<string, unknown> } | null;
  if (!g || !port || label < 0) return { problem: 'the script gave nothing' };
  // (the mark just above the label or, in a block with its label above its mark, just under it)
  const isMark = (l: string | undefined) => /^\s*(?:\/\/|;)\s*@block\b/.test(l ?? ''), isEnd = (l: string) => /^\s*(?:\/\/|;)\s*@end\b/.test(l);
  let from = label, to = label;
  if (isMark(all[label - 1])) from--;
  while (to < all.length - 1 && !isEnd(all[to])) to++;
  return { lines: all.slice(from, to + 1), bytes: blockBytes(port.type, g.value, g.inputs), type: port.type };
}

/* ---- a new script for such a block (the Inspector's Script → New script) ---- */

/** the type a script takes a block's bytes in as, the one that says most of them: words for words, a text in the
 *  block's encoding (with a 0, a length or bit 7 where each text ends) for a text that reads as one, else bytes */
export function asmDataShape(kind: AsmDataKind, enc: TextEncoding | null | undefined, bytes: Uint8Array | null): string {
  if (kind === 'words') return !bytes || bytes.length % 2 === 0 ? 'word[]' : 'byte[]';
  if (kind !== 'text') return 'byte[]';
  const word = { petscii: 'text', screen: 'textsc', 'petscii-mixed': 'textmix', 'screen-mixed': 'textscmix' }[enc ?? 'petscii'];
  if (!bytes?.length) return word;
  const reads = (s: string): boolean => {
    try {
      const t = parseBlockType(s), r = blockRead(t, a => bytes[a] ?? 0, 0, bytes.length), b = blockBytes(t, r.value);
      return r.next === bytes.length && b.length === bytes.length && b.every((x, i) => x === bytes[i]);
    } catch { return false; }
  };
  // (a 0 last ends a text: in screen codes it would read as an @)
  const tries = [...(bytes[bytes.length - 1] === 0 ? [`${word} zero[]`] : []), word, `${word} zero[]`, `${word} bit7[]`, `${word} length[]`];
  return tries.find(reads) ?? 'byte[]';
}

const TITLE: Readonly<Record<AsmDataKind, string>> = {
  music: 'Music, for a music block', data: 'Data, for a data block', table: 'A table, for a table block', text: 'Text, for a text block', words: 'Words, for a block of words', fill: 'A fill, for a fill block',
};

/**
 * A new script for a block that is no graphics, in JavaScript or Python: it has what the block had in
 * `block.inputs.data` as `shape` says (asmDataShape), and gives it back, as it is until one of its other inputs says
 * otherwise, so the program is the same when the block has just got it.
 */
export function dataScriptStarter(kind: AsmDataKind, code: Extract<ScriptCode, 'js' | 'py'>, shape = asmDataShape(kind, null, null)): ScriptTemplate {
  const py = code === 'py', c = py ? '#' : '//', t = parseBlockType(shape), texts = t.kind === 'list' && t.of.kind === 'text', text = t.kind === 'text', words = !texts && t.kind === 'list' && blockTypeSize(t.of) === 2;
  const what = text ? 'text' : texts ? 'texts' : words ? 'words' : 'bytes', w = Math.max(9, shape.length + 1);
  const decl = (io: 'in' | 'out', name: string, type: string, note: string) => `${c} @${io.padEnd(3)} ${`${name}:`.padEnd(8)} ${type.padEnd(w + 4)} ${c} ${note}`;
  const patch = kind === 'music';
  const about = text || texts ? 'The block\'s text, as it is or back to front' : patch ? 'The block\'s music, with a byte of it changed' : words ? 'The block\'s words, with a number added to each' : 'The block\'s bytes, with a number added to each and some of their bits turned over';
  const head = [
    `${c} ${TITLE[kind]}: a script that makes the ${what} of a block of an Assembler project.`,
    `${c} The Inspector's Script gives the block this script. What the block had is block.inputs.data: ${text ? 'a text' : texts ? 'a list of texts' : 'a list of numbers'},`,
    `${c} the same each time it runs. The block's lines are then what the script gives with`,
    `${c} block.output("data", …), as many ${text ? 'characters' : what} as it gives.`,
    '',
    `${c} @about ${about}`,
    decl('in', 'data', shape, `the block's own ${what}`),
  ];
  const out = decl('out', 'data', shape, `the ${what}, under the block's label`);
  const src = (ins: string[], js: string[], pyl: string[]) => [...head, ...ins, out, '', ...(py ? pyl : js)].join('\n') + '\n';
  let source: string;
  if (text || texts) {
    const ins = [decl('in', 'reverse', 'bool = false', `${text ? 'the text' : 'each text'} back to front`)];
    source = text ? src(ins, [
      'const { data, reverse } = block.inputs;',
      'const text = reverse ? [...data].reverse().join("") : data;',
      'block.output("data", text);',
      'print(text.length + " characters");',
    ], [
      'data, reverse = block.inputs.data, block.inputs.reverse',
      'text = data[::-1] if reverse else data',
      'block.output("data", text)',
      'print(f"{len(text)} characters")',
    ]) : src(ins, [
      'const { data, reverse } = block.inputs;',
      'const texts = data.map((t) => (reverse ? [...t].reverse().join("") : t));',
      'block.output("data", texts);',
      'print(texts.length + " texts");',
    ], [
      'data, reverse = block.inputs.data, block.inputs.reverse',
      'texts = [t[::-1] if reverse else t for t in data]',
      'block.output("data", texts)',
      'print(f"{len(texts)} texts")',
    ]);
  } else if (patch) {
    source = src([decl('in', 'at', 'word = 0', 'which byte is changed, counted from the first'), decl('in', 'value', 'number = -1', 'what it is made (0 to 255; -1: nothing is changed)')], [
      'const { data, at, value } = block.inputs;',
      'const bytes = [...data];',
      'if (value >= 0 && at < bytes.length) bytes[at] = value;',
      'block.output("data", bytes);',
      'print(bytes.length + " bytes");',
    ], [
      'data, at, value = block.inputs.data, block.inputs.at, block.inputs.value',
      'values = list(data)',
      'if value >= 0 and at < len(values):',
      '    values[at] = value',
      'block.output("data", values)',
      'print(f"{len(values)} bytes")',
    ]);
  } else if (words) {
    source = src([decl('in', 'add', 'sword = 0', 'added to each word')], [
      'const { data, add } = block.inputs;',
      'const words = data.map((w) => (w + add) & 0xffff);',
      'block.output("data", words);',
      'print(words.length + " words");',
    ], [
      'data, add = block.inputs.data, block.inputs.add',
      'words = [(w + add) & 0xffff for w in data]',
      'block.output("data", words)',
      'print(f"{len(words)} words")',
    ]);
  } else {
    source = src([decl('in', 'add', 'sbyte = 0', 'added to each byte'), decl('in', 'mask', 'byte = 0', 'the bits of each byte that are turned over (EOR)')], [
      'const { data, add, mask } = block.inputs;',
      'const bytes = data.map((b) => ((b + add) & 255) ^ mask);',
      'block.output("data", bytes);',
      'print(bytes.length + " bytes");',
    ], [
      'data, add, mask = block.inputs.data, block.inputs.add, block.inputs.mask',
      'values = [((b + add) & 255) ^ mask for b in data]',
      'block.output("data", values)',
      'print(f"{len(values)} bytes")',
    ]);
  }
  return { name: `${kind}_script`, title: TITLE[kind], about, source, code, pads: [] };
}
