/* =====================================================================
 * The tools of an AI client (MCP, spec 13.11) for the script blocks of an Assembler project (spec 10.7): the blocks of
 * a source that call a script and hold the tables, graphics or code the script gave.
 *
 *   script_blocks    the blocks of the sources and how each stands, the scripts a block can call (the project's, the
 *                    library's, the templates), and what one script takes and gives: its inputs with their types, own
 *                    values and alternatives, its outputs (read)
 *   script_block     a block put in a source, or the one on a line changed, and run: its script, the scripts after it
 *                    in series, the inputs' values, the outputs' labels; the lines the scripts gave are written (write)
 *
 * As the other tools, nothing here runs a script or writes a file. script_block's arguments become the job the block's
 * own dialog makes (mcpBlockJob); the window runs it as Run and insert does (scriptBlockRun, in the scripts' worker),
 * and what it gave becomes the change to the file the user is shown, as asm_write's is (mcpBlockPlan: a
 * McpAsmWritePlan of the one file). A template a block calls is added to the project when the block is written.
 * ===================================================================== */
import { args, count, obj, type McpAnswer, type McpTool } from './mcp-base';
import {
  asmScriptBlockAt, asmScriptBlocks, blockChainMulticolor, blockChainTakes, scriptBlockJob, scriptBlockLabel,
  type AsmScriptBlock, type BlockStep, type BlockWorld, type ScriptBlockJob, type ScriptBlockPlan, type ScriptBlockStatus,
} from './asm-script-blocks';
import { blockChoices, scriptBlockSpec, type BlockPort, type BlockType, type ScriptBlockSpec } from './script-block';
import { MCP_READ_ONLY, mcpAsmWritePlan, mcpWriteCheck, mcpWriteLine, type McpAsmWritePlan, type McpHeard } from './mcp-live';
import type { ScriptAssemblerData } from './script-assembler';

/** the most scripts a block has after its first, the inputs of one script given a value, the characters of a value,
 *  and the scripts one answer lists */
export const MCP_BLOCK_LIMITS = { then: 8, inputs: 64, value: 4000, listed: 300 } as const;

/** a script a block can call, as the window knows it: the project's, the library's (of another name), or a template
 *  (`title`: the template's; a copy of it is added to the project when a block that calls it is written) */
export interface McpBlockScript { name: string; source: string; code: 'js' | 'py'; from: 'project' | 'library' | 'template'; title?: string }

/** what the outputs of a script can be asked for by (script_blocks' "gives") */
export const MCP_BLOCK_GIVES = ['sprite', 'char', 'bitmap', 'screen', 'table', 'text', 'code'] as const;
type Gives = typeof MCP_BLOCK_GIVES[number];

const FILE = { type: 'string', maxLength: 200, description: 'A source of the Assembler project, by its path in the project\'s folder, as "main.asm"' };
const LANGUAGE = { type: 'string', enum: ['javascript', 'python'], description: 'For a template, which is there in both: the language of the copy ("javascript" when not given). A script of the project or the library is the one it is' };
const VALUE = { type: ['string', 'number', 'boolean', 'null'], description: 'The value as it is written in the source: a number (16, "$20"), true or false, a text in quotes ("\\"over\\""), a name of the program or arithmetic ("STEPS*2"), a table of the source by its label ("ramp", "ramp[16]"), or values written out ("[1, 2, $ff]"). null or "": the script\'s own value' };
const INPUTS = { type: 'object', additionalProperties: VALUE, description: 'The inputs given a value, by name. An input left out has the script\'s own value (in a block that is there already: the value it had)' };

export const MCP_BLOCK_TOOLS: readonly McpTool[] = [
  { name: 'script_blocks', title: 'Script blocks: read',
    description: [
      'The script blocks of an Assembler project: blocks of a source that call a script (JavaScript or Python) and hold what it gave, written by Mimir as tables, graphics (sprites, chars, a bitmap, a screen), text or code under labels. A block can call several scripts in series: each one after the first goes on with what the ones before it gave (a star, then turned round, then inverted).',
      'Without "script": the blocks of the sources with how each stands (as its scripts and inputs make it, not run yet, its inputs changed, its lines changed by hand, broken), and the scripts a block can call: the project\'s, the library\'s, and the templates (ready-made animations, tables and effects; "gives" lists only those that give that kind).',
      'With "script": what that script takes and gives: each input with its type, its own value and, when it is one of a few, its alternatives (true and false; the words or numbers its type names, as text of over|cut|after), and each output with its type. Read this before script_block gives a script its inputs.',
    ].join(' '),
    inputSchema: obj({
      script: { type: 'string', maxLength: 80, description: 'A script\'s name, as the list gives it ("anim_star")' },
      language: LANGUAGE,
      gives: { type: 'string', enum: [...MCP_BLOCK_GIVES], description: 'Without "script": only the scripts with an output of this kind: sprites, chars, a bitmap, a screen, a table of numbers, a text, or code' },
    }) },
  { name: 'script_block', title: 'Script block: write and run', write: true,
    description: [
      'Put a script block in a source of an Assembler project, or change the one on a line, and run it: Mimir runs the block\'s scripts with the inputs given and writes what the last one gave into the source, as the block\'s own dialog does (Run and insert, Run and update). The program\'s code then uses the labels the outputs got.',
      'A line inside a block that is there: that block is changed (what is not given stays as it is) and run again; with nothing but "file" and "line" it is only run again. Any other line: a new block goes in before it, and "script" is needed.',
      '"then" puts scripts after the first, in series: each takes what the ones before it gave by itself where the names and types fit (the graphics or table of the script just before it, the numbers of the same name), and "takes" says it otherwise. "outputs" gives the last script\'s outputs their labels (a new block: every output, under its own name where that is free; a block that is there keeps its labels, also when its last script is another: an output of the same name, or the only one of its kind, takes the label that was there).',
      'A template named that the project does not have is added to the project as a copy. script_blocks lists the scripts and says what each takes. Unless the user has allowed changes without asking, Mimir shows them the lines first and they apply or decline; they can undo with Ctrl+Z in the editor. Nothing is written while a value does not fit its type, a script stops, or the block\'s lines would break sources that assembled: the answer says why. Sources that did not assemble before are written, with a warning.',
    ].join(' '),
    inputSchema: obj({
      file: FILE,
      line: { type: 'integer', minimum: 1, description: 'A line of the block to change (asm_read and script_blocks give them), or the line a new block is put in before (the line after the last: at the end)' },
      script: { type: 'string', maxLength: 80, description: 'The block\'s first script: one of the project, the library or a template, by its name' },
      language: LANGUAGE,
      inputs: INPUTS,
      then: { type: 'array', maxItems: MCP_BLOCK_LIMITS.then, description: 'The scripts that run after the first, in order (an empty list: none). Given for a block that is there, it is the whole series anew',
        items: obj({
          script: { type: 'string', maxLength: 80, description: 'The script\'s name' },
          language: LANGUAGE,
          inputs: INPUTS,
          takes: { type: 'object', additionalProperties: { type: 'string', maxLength: 80 }, description: 'What an input takes from the scripts before it, by the input\'s name: the name of an output of theirs (or of an input of theirs, as it ran with). Left out: taken by itself where names and types fit' },
        }, ['script']) },
      outputs: { type: 'object', additionalProperties: { type: ['string', 'null'], maxLength: 80 }, description: 'The labels of the last script\'s outputs, by the output\'s name ("sprites": "ship"). null or "": that output is not written' },
      reason: { type: 'string', maxLength: 500, description: 'A line for the user saying why, shown with the lines' },
    }, ['file', 'line']) },
];

// ---- reading -----------------------------------------------------------------------------------------------------

const LANG = { js: 'JavaScript', py: 'Python' } as const;
const FROM = { project: 'the project', library: 'the script library', template: 'a template' } as const;
const STATE: Record<ScriptBlockStatus['state'], string> = {
  new: 'not run yet', ok: 'as its script and inputs make it', stale: 'its inputs or its script changed since it was run', edited: 'its lines were changed by hand', broken: 'broken', unknown: 'not known',
};
const one = (s: string, max = 300) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const codeOf = (v: unknown): 'js' | 'py' | null => (v === 'python' || v === 'py' ? 'py' : v === 'javascript' || v === 'js' ? 'js' : null);

/** what a type is, as "gives" asks for it (null: a number, a record: nothing asked for by a kind) */
function givesOf(t: BlockType): Gives | null {
  if (t.kind === 'code') return 'code';
  if (t.kind === 'text') return 'text';
  if (t.kind === 'gfx') return t.of;
  if (t.kind === 'list') return t.of.kind === 'gfx' ? t.of.of : t.of.kind === 'num' ? 'table' : t.of.kind === 'text' ? 'text' : t.of.kind === 'record' ? 'table' : null;
  return null;
}
const specOf = (s: McpBlockScript): ScriptBlockSpec => scriptBlockSpec(s.source, s.code);
const portLine = (p: BlockPort, input: boolean): string => {
  const c = input ? blockChoices(p.type) : null;
  return `- ${p.name}: ${p.typeText}${input ? (p.default != null ? ` = ${one(p.default, 120)}` : ' (no value of its own: the block must give one)') : ''}${c ? ` · one of ${c.map(x => x.value).join(', ')}` : ''}${p.comment ? ` · ${one(p.comment, 400)}` : ''}`;
};
/** a block's scripts in the order they run, as it is called */
const blockName = (b: Pick<AsmScriptBlock, 'script' | 'then'>): string => [b.script, ...b.then.map(x => x.script)].join(' → ');

/** the script of a name, as a block finds it: the project's, else the library's, else the template in the language
 *  asked for (JavaScript when none is) */
export function mcpBlockFind(scripts: readonly McpBlockScript[], name: string, code: 'js' | 'py' | null = null): McpBlockScript | null {
  const own = scripts.find(s => s.name === name && s.from === 'project') ?? scripts.find(s => s.name === name && s.from === 'library');
  if (own) return own;
  const tpl = scripts.filter(s => s.name === name && s.from === 'template');
  return tpl.find(s => s.code === (code ?? 'js')) ?? tpl[0] ?? null;
}

/** what script_blocks reads: whether an Assembler project is open with a folder, the blocks of its sources as they
 *  stand, and the scripts a block can call */
export interface McpBlocksCtx { asm: boolean; folder: boolean; blocks: readonly ScriptBlockStatus[]; scripts: readonly McpBlockScript[] }

const NOT_ASM = 'Script blocks are blocks of an Assembler project\'s sources, and the project open is a re-assembled program: it has none. (run_script runs a script on such a program.)';
const NO_FOLDER = 'The Assembler project has no folder open yet: there are no sources to put a script block in.';

export function mcpScriptBlocks(ctx: McpBlocksCtx, input: unknown = {}): McpAnswer {
  const a = args(input);
  if (!ctx.asm) return { text: NOT_ASM, isError: true };
  if (!ctx.folder) return { text: NO_FOLDER, isError: true };
  const code = codeOf(a.language);
  if (typeof a.script === 'string' && a.script.trim()) {
    const name = a.script.trim(), s = mcpBlockFind(ctx.scripts, name, code);
    if (!s) {
      const near = [...new Set(ctx.scripts.map(x => x.name))].filter(n => n.toLowerCase().includes(name.toLowerCase().replace(/^anim_|^chars_|^bitmap_|^screen_/, ''))).slice(0, 12);
      return { text: `No script is called "${name.slice(0, 80)}" (in the project, the library or among the templates).${near.length ? ` Like it: ${near.join(', ')}.` : ''} script_blocks without "script" lists them.`, isError: true };
    }
    const spec = specOf(s), other = s.from === 'template' && ctx.scripts.some(x => x.from === 'template' && x.name === s.name && x.code !== s.code);
    const out = [`${s.name} · ${LANG[s.code]} · ${s.from === 'template' ? `a template${s.title ? ` (${s.title})` : ''}${other ? `, also in ${LANG[s.code === 'js' ? 'py' : 'js']}` : ''}: a copy is added to the project when a block calls it` : `from ${FROM[s.from]}`}`];
    if (spec.about) out.push(`About: ${one(spec.about, 1200)}`);
    if (spec.problems.length) out.push(`Its declarations have problems (a block cannot call it until they are put right): ${spec.problems.slice(0, 6).map(p => `line ${p.line}: ${one(p.msg)}`).join('; ')}`);
    out.push(spec.inputs.length ? `Inputs (${spec.inputs.length}):` : 'It takes no inputs.', ...spec.inputs.map(p => portLine(p, true)));
    out.push(spec.outputs.length ? `Outputs (${spec.outputs.length}):` : 'It declares no output (// @out name: type): a block cannot call it.', ...spec.outputs.map(p => portLine(p, false)));
    const used = ctx.blocks.filter(b => [b.block.script, ...b.block.then.map(x => x.script)].includes(s.name));
    if (used.length) out.push(`Called by ${count(used.length, 'block')}: ${used.slice(0, 12).map(b => `${b.block.file} line ${b.block.line}`).join(', ')}`);
    return { text: out.join('\n') };
  }
  const gives = typeof a.gives === 'string' && (MCP_BLOCK_GIVES as readonly string[]).includes(a.gives) ? a.gives as Gives : null;
  const out: string[] = [];
  if (!gives) {
    out.push(ctx.blocks.length ? `Script blocks in the sources (${ctx.blocks.length}):` : 'The sources have no script block yet (script_block puts one in).');
    for (const st of ctx.blocks.slice(0, 100)) {
      const b = st.block;
      out.push(`- ${b.file} lines ${b.line}–${b.last}: ${blockName(b)} · ${STATE[st.state]}${st.msg && st.state !== 'ok' ? ` (${one(st.msg)})` : ''}`);
      const ins = [...b.ins.map(i => `${i.name} = ${one(i.value, 80)}`), ...b.then.flatMap(x => [...x.takes.map(t => `${x.script}: ${t.name} <- ${t.from}`), ...x.ins.map(i => `${x.script}: ${i.name} = ${one(i.value, 80)}`)])];
      if (ins.length) out.push(`    inputs: ${ins.join('; ')}`);
      if (b.outs.length) out.push(`    outputs: ${b.outs.map(o => `${o.name} = ${o.label}`).join(', ')}`);
    }
    if (ctx.blocks.length > 100) out.push(`  … and ${ctx.blocks.length - 100} more`);
    out.push('');
  }
  // the scripts a block can call: those that declare an output (a template once, with its languages)
  type Row = { s: McpBlockScript; spec: ScriptBlockSpec; langs: string };
  const rows: Row[] = [], seen = new Set<string>();
  for (const s of ctx.scripts) {
    if (s.from === 'template' && mcpBlockFind(ctx.scripts, s.name, s.code)?.from !== 'template') continue;
    const key = `${s.from === 'template' ? 't' : 'o'}:${s.name}`;
    if (seen.has(key)) continue;
    const spec = specOf(s);
    if (!spec.outputs.length || (gives && !spec.outputs.some(p => givesOf(p.type) === gives))) continue;
    seen.add(key);
    rows.push({ s, spec, langs: s.from === 'template' ? [...new Set(ctx.scripts.filter(x => x.from === 'template' && x.name === s.name).map(x => LANG[x.code]))].join(' and ') : LANG[s.code] });
  }
  const line = (r: Row) => `- ${r.s.name} (${r.langs})${r.s.title ? `: ${one(r.s.title, 120)}` : r.spec.about ? `: ${one(r.spec.about, 120)}` : ''} · gives ${r.spec.outputs.map(p => `${p.name}: ${p.typeText}`).join(', ')}`;
  const part = (from: McpBlockScript['from'], head: string) => {
    const list = rows.filter(r => r.s.from === from);
    if (list.length) out.push(`${head} (${list.length}):`, ...list.slice(0, MCP_BLOCK_LIMITS.listed).map(line));
    return list.length;
  };
  const n = part('project', 'Scripts of the project a block can call') + part('library', 'Scripts of the script library') + part('template', 'Templates (a copy is added to the project when a block calls one)');
  if (!n) out.push(gives ? `No script gives ${gives === 'table' ? 'a table' : gives === 'code' ? 'code' : `a ${gives}`}.` : 'No script declares an output (// @out name: type), so there is none a block can call.');
  else out.push('', 'script_blocks with "script" says what one takes (its inputs\' types, own values and alternatives) and gives; script_block puts a block in a source and runs it.');
  return { text: out.join('\n') };
}

// ---- a block written and run -------------------------------------------------------------------------------------

/** what kind of thing an output is, for a label to follow it to another script: the sprites, a table, a number */
const outKind = (p: BlockPort): string => {
  const t = p.type;
  if (t.kind === 'gfx') return `gfx:${t.of}`;
  if (t.kind === 'list') return t.of.kind === 'gfx' ? `gfx:${t.of.of}` : t.lohi ? 'lohi' : `list:${t.of.kind}`;
  return t.kind;
};

/** script_block's arguments, read: `ins`, `outs` and `then` null when not given (a block that is there keeps its own);
 *  a value null: taken away */
export interface McpBlockAsk {
  file: string; line: number; script: string | null; code: 'js' | 'py' | null;
  ins: Record<string, string | null> | null;
  then: { script: string; code: 'js' | 'py' | null; ins: Record<string, string | null>; takes: Record<string, string> | null }[] | null;
  outs: Record<string, string | null> | null;
  reason: string;
}

/** an input's value as it is written in the source (null: none, the script's own) */
function written(v: unknown, what: string): string | null {
  if (v == null) return null;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error(`${what}: ${v} is no number a source can have`); return String(v); }
  if (typeof v !== 'string') throw new Error(`${what}: a value is written as text, as in the source ("16", "\\"over\\"", "ramp", "[1, 2, 3]")`);
  const t = v.trim();
  if (/[\r\n]/.test(t)) throw new Error(`${what}: a value is one line of the source`);
  if (t.length > MCP_BLOCK_LIMITS.value) throw new Error(`${what}: at most ${MCP_BLOCK_LIMITS.value} characters`);
  return t === '' ? null : t;
}
function valuesOf(v: unknown, what: string): Record<string, string | null> {
  const o = args(v), names = Object.keys(o);
  if (v != null && (typeof v !== 'object' || Array.isArray(v))) throw new Error(`${what}: the values by the inputs' names, as {"frames": 8, "join": "\\"after\\""}`);
  if (names.length > MCP_BLOCK_LIMITS.inputs) throw new Error(`${what}: at most ${MCP_BLOCK_LIMITS.inputs} in one call`);
  return Object.fromEntries(names.map(n => [n, written(o[n], `${what}.${n.slice(0, 40)}`)]));
}
const nameOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${what}: a script's name is missing ("anim_star"; script_blocks lists them)`);
  return v.trim().slice(0, 80);
};

/** script_block's arguments as they are meant; or what is wrong with them */
export function mcpBlockAsk(input: unknown): McpBlockAsk | { error: string } {
  const a = args(input);
  try {
    if (typeof a.file !== 'string' || !a.file.trim()) throw new Error('file: the source is missing: a path in the project\'s folder, as "main.asm"');
    if (typeof a.line !== 'number' || !Number.isInteger(a.line) || a.line < 1) throw new Error('line: a line of the source is missing (1 is its first; asm_read gives them)');
    let then: McpBlockAsk['then'] = null;
    if (a.then != null) {
      if (!Array.isArray(a.then)) throw new Error('then: a list of the scripts that run after the first, as [{"script": "anim_rotate"}]');
      if (a.then.length > MCP_BLOCK_LIMITS.then) throw new Error(`then: at most ${MCP_BLOCK_LIMITS.then} scripts after the first`);
      then = a.then.map((raw, i) => {
        const x = args(raw), what = `then ${i + 1}`;
        let takes: Record<string, string> | null = null;
        if (x.takes != null) {
          if (typeof x.takes !== 'object' || Array.isArray(x.takes)) throw new Error(`${what}: takes: what its inputs take, by their names, as {"source": "sprites"}`);
          takes = Object.fromEntries(Object.entries(x.takes as Record<string, unknown>).map(([k, v]) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${what}: takes.${k.slice(0, 40)}: the name of an output (or an input) of a script before it`); return [k, v.trim().slice(0, 80)]; }));
        }
        return { script: nameOf(x.script, `${what}: script`), code: codeOf(x.language), ins: valuesOf(x.inputs, `${what}: inputs`), takes };
      });
    }
    let outs: McpBlockAsk['outs'] = null;
    if (a.outputs != null) {
      if (typeof a.outputs !== 'object' || Array.isArray(a.outputs)) throw new Error('outputs: the labels by the outputs\' names, as {"sprites": "ship"}');
      outs = Object.fromEntries(Object.entries(a.outputs as Record<string, unknown>).map(([k, v]) => {
        if (v != null && typeof v !== 'string') throw new Error(`outputs.${k.slice(0, 40)}: a label is a name ("ship"), or null for an output that is not written`);
        const l = typeof v === 'string' ? v.trim() : '';
        if (l && !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(l)) throw new Error(`outputs.${k.slice(0, 40)}: "${l.slice(0, 40)}" is no label: letters, digits and _, not starting with a digit`);
        return [k, l || null];
      }));
    }
    return {
      file: a.file.trim().replace(/\\/g, '/').replace(/^\.\//, ''), line: a.line, script: a.script == null ? null : nameOf(a.script, 'script'), code: codeOf(a.language),
      ins: a.inputs == null ? null : valuesOf(a.inputs, 'inputs'), then, outs,
      reason: typeof a.reason === 'string' ? a.reason.replace(/\s+/g, ' ').trim().slice(0, 500) : '',
    };
  } catch (e) { return { error: `${(e as Error).message}. Nothing was run.` }; }
}

/** a block's job as script_block asks for it: the job, how the block is called, whether it is a new one, and the
 *  templates it calls that the project does not have yet */
export interface McpBlockJob { job: ScriptBlockJob; name: string; isNew: boolean; line: number; adds: McpBlockScript[] }

/** the names given that a script has no input of: said with the ones it has */
function unknownInput(s: McpBlockScript, spec: ScriptBlockSpec, names: string[], what: string): string | null {
  const bad = names.find(n => !spec.inputs.some(p => p.name === n));
  return bad == null ? null : `${what}: the script ${s.name} has no input "${bad.slice(0, 40)}" (it has ${spec.inputs.map(p => p.name).join(', ') || 'none'})`;
}

/**
 * What script_block asks for as the job of a block (nothing is run): the block on the line changed, or a new one put
 * in before it. `world`: the sources as the editors have them and the program they make; `scripts`: the scripts a
 * block can call. Or why there is none.
 */
export function mcpBlockJob(world: BlockWorld, ask: McpBlockAsk, scripts: readonly McpBlockScript[]): McpBlockJob | { error: string } {
  const no = (why: string) => ({ error: `${why}. Nothing was run.` });
  const src = world.files.find(f => f.path === ask.file) ?? world.files.find(f => f.path.toLowerCase() === ask.file.toLowerCase());
  if (!src) return no(`file: the project has no source "${ask.file.slice(0, 120)}" (its sources: ${world.files.map(f => f.path).slice(0, 30).join(', ') || 'none'})`);
  const lines = src.text.split(/\r?\n/), n = lines.length > 1 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
  const b = asmScriptBlockAt(asmScriptBlocks(world.files).blocks, src.path, ask.line);
  if (!b && ask.line > n + 1) return no(`line: ${src.path} has ${count(n, 'line')}: a new block goes in before line 1 to ${n + 1} (${n + 1}: at the end)`);
  if (!b && !ask.script) return no(`script: line ${ask.line} of ${src.path} is in no script block, so a new one goes in before it: name its script (script_blocks lists the scripts and the blocks with their lines)`);
  const adds: McpBlockScript[] = [];
  const find = (name: string, code: 'js' | 'py' | null, what: string): McpBlockScript | string => {
    const s = mcpBlockFind(scripts, name, code);
    if (!s) return `${what}: no script is called "${name}" (in the project, the library or among the templates: script_blocks lists them)`;
    const spec = specOf(s);
    if (spec.problems.length) return `${what}: the declarations of the script ${s.name} have a problem (line ${spec.problems[0].line}: ${one(spec.problems[0].msg)})`;
    if (s.from === 'template' && !adds.includes(s)) adds.push(s);
    return s;
  };
  const first = find(ask.script ?? b!.script, ask.code, 'script');
  if (typeof first === 'string') return no(first);
  const spec = specOf(first), same = !!b && b.script === first.name;
  // the first script's inputs: what the block gave them (the same script still), with what is given now
  const ins: Record<string, string> = same ? Object.fromEntries(b!.ins.map(i => [i.name, i.value])) : {};
  const bad = unknownInput(first, spec, Object.keys(ask.ins ?? {}), 'inputs');
  if (bad) return no(bad);
  for (const [k, v] of Object.entries(ask.ins ?? {})) { if (v == null) delete ins[k]; else ins[k] = v; }
  for (const k of Object.keys(ins)) if (!spec.inputs.some(p => p.name === k)) delete ins[k];
  // the scripts after it: the ones given, wired as the dialog wires a script put in a series; else the block's own
  let then: BlockStep[] = [];
  if (ask.then) {
    const specs = [spec];
    for (const [i, x] of ask.then.entries()) {
      const what = `then ${i + 1}`, s = find(x.script, x.code, `${what}: script`);
      if (typeof s === 'string') return no(s);
      const sp = specOf(s), given = Object.fromEntries(Object.entries(x.ins).filter((e): e is [string, string] => e[1] != null));
      const wrong = unknownInput(s, sp, [...Object.keys(x.ins), ...Object.keys(x.takes ?? {})], what);
      if (wrong) return no(wrong);
      const both = Object.keys(x.takes ?? {}).find(k => k in given);
      if (both) return no(`${what}: the input ${both} is given a value and takes one: one of the two`);
      const takes = { ...blockChainTakes(specs, sp, given), ...(x.takes ?? {}) };
      for (const k of Object.keys(given)) delete takes[k];
      if (blockChainMulticolor(specs, sp, takes, given)) given.multicolor = 'true';
      then.push({ script: { name: s.name, source: s.source, code: s.code }, ins: given, takes });
      specs.push(sp);
    }
  } else if (b) {
    const was = scriptBlockJob(world, b, first, name => { const s = mcpBlockFind(scripts, name); if (s?.from === 'template' && !adds.includes(s)) adds.push(s); return s ? { name: s.name, source: s.source, code: s.code } : null; }).then ?? [];
    const gone = was.find(x => x.missing);
    if (gone) return no(`the block's script ${gone.script.name} was not found (in the project, the library or among the templates): give "then" anew`);
    then = [...was];
  }
  // the last script's outputs: the block's labels (the same last script still), every output for a new block
  const last = then.length ? then[then.length - 1].script : first, lastSpec = scriptBlockSpec(last.source, last.code);
  if (!lastSpec.outputs.length) return no(`the script ${last.name} declares no output (// @out name: type): a block has nothing of it to write`);
  const wasLast = b ? (b.then.length ? b.then[b.then.length - 1].script : b.script) : null;
  const outs: Record<string, string> = {}, taken = new Set<string>();
  if (wasLast === last.name) { for (const o of b!.outs) if (lastSpec.outputs.some(p => p.name === o.name)) outs[o.name] = o.label; }
  else if (b) {
    // another last script: the block's labels stay with the outputs they can, as in the block's dialog, so that what
    // the source says of them (lda sine,x, the sprite pointer of ship) still holds: an output of the same name keeps
    // its label, and the only new output of a kind takes the label the only one of that kind left over had
    const wasScript = mcpBlockFind(scripts, wasLast!), wasSpec = wasScript ? scriptBlockSpec(wasScript.source, wasScript.code) : null;
    const lohiOf = (p: BlockPort | undefined) => !!p && p.type.kind === 'list' && !!p.type.lohi;
    for (const o of b.outs) {
      const p = lastSpec.outputs.find(x => x.name === o.name);
      if (p && (!wasSpec || lohiOf(wasSpec.outputs.find(q => q.name === o.name)) === lohiOf(p))) outs[o.name] = o.label;
    }
    if (wasSpec) {
      const left = b.outs.flatMap(o => { const port = wasSpec.outputs.find(q => q.name === o.name); return port && !lastSpec.outputs.some(p => p.name === o.name) ? [{ label: o.label, port }] : []; });
      const news = lastSpec.outputs.filter(p => !wasSpec.outputs.some(q => q.name === p.name));
      for (const p of news) {
        const like = left.filter(x => outKind(x.port) === outKind(p));
        if (like.length === 1 && news.filter(q => outKind(q) === outKind(p)).length === 1) outs[p.name] = like[0].label;
      }
    }
  }
  const badOut = Object.keys(ask.outs ?? {}).find(k => !lastSpec.outputs.some(p => p.name === k));
  if (badOut != null) return no(`outputs: the script ${last.name} has no output "${badOut.slice(0, 40)}" (it has ${lastSpec.outputs.map(p => p.name).join(', ')})`);
  const fresh = wasLast !== last.name;
  for (const p of lastSpec.outputs) {
    const lohi = p.type.kind === 'list' && !!p.type.lohi, asked = ask.outs && p.name in ask.outs;
    if (asked) { const l = ask.outs![p.name]; if (l == null) delete outs[p.name]; else outs[p.name] = l; }
    else if (fresh && !(p.name in outs)) outs[p.name] = scriptBlockLabel(world, p.name, lohi, taken);
    const l = outs[p.name];
    if (l) for (const x of lohi ? [`${l}_lo`, `${l}_hi`] : [l]) taken.add(x);
  }
  if (!Object.keys(outs).length) return no('outputs: no output is left to write: a block writes at least one');
  const job: ScriptBlockJob = { world, file: src.path, text: src.text, block: b ?? null, ...(b ? {} : { at: ask.line }), script: { name: first.name, source: first.source, code: first.code }, ins, outs, ...(then.length ? { then } : {}) };
  return { job, name: [first.name, ...then.map(x => x.script.name)].join(' → '), isNew: !b, line: b ? b.line : ask.line, adds };
}

/** what a block's run came to, for the user and the client: the change to its file as asm_write's is shown, what the
 *  block is and writes, what the scripts printed, and the templates added to the project with it */
export interface McpBlockPlan {
  write: McpAsmWritePlan;
  name: string; isNew: boolean; file: string; line: number;
  outputs: { label: string; what: string }[];
  warnings: string[]; prints: string[]; adds: string[];
}

const printed = (prints: readonly string[]): string[] => (prints.length ? ['The scripts printed:', ...prints.slice(-12).map(p => `  ${one(p, 400)}`)] : []);

/**
 * A block's run as the change to its file: `made` the job, `plan` what scriptBlockRun gave, `prints` what the scripts
 * printed. `error`: nothing can be written, and why; `same`: the block is as it was, nothing to write.
 */
export function mcpBlockPlan(data: ScriptAssemblerData | null, made: McpBlockJob, plan: ScriptBlockPlan, prints: readonly string[], reason: string): McpBlockPlan | { error: string } | { same: string } {
  const what = `script block ${made.name}`;
  if (!plan.ok) return { error: [`The ${what} was not written: ${plan.problems.slice(0, 8).map(p => one(p, 500)).join('; ') || 'it could not be run'}.`, ...printed(prints)].join('\n') };
  if (plan.newText === made.job.text) return { same: [`The ${what} (${made.job.file} line ${made.line}) is as its ${made.name.includes(' → ') ? 'scripts' : 'script'} and inputs make it: nothing changed.`, ...printed(prints)].join('\n') };
  const write = mcpAsmWritePlan(data, true, { edits: [{ file: made.job.file, text: plan.newText }], reason });
  if ('error' in write) return { error: `The ${what} was run, and its lines could not be written: ${write.error}` };
  if (write.before[made.job.file] !== made.job.text) return { error: `The ${what} was run, and ${made.job.file} changed meanwhile: nothing was written. Ask again.` };
  return { write, name: made.name, isNew: made.isNew, file: made.job.file, line: made.line, outputs: plan.outputs.map(o => ({ label: o.label, what: o.what })), warnings: [...plan.warnings], prints: [...prints], adds: made.adds.map(s => s.name) };
}

/** script_block's answer once the block's lines are written (`done`), or were not */
export function mcpBlockAnswer(p: McpBlockPlan, outcome: 'done' | 'declined' | 'readonly' | 'debugging' | 'changed', heard: readonly McpHeard[] = []): McpAnswer {
  const what = `script block ${p.name}`, lines = p.write.shown.map(s => `- ${mcpWriteLine(s)}`);
  if (outcome !== 'done') {
    const why = outcome === 'declined' ? 'The user declined the block in Mimir: nothing was written. Do not ask again unless they tell you to.'
      : outcome === 'debugging' ? 'The Assembler is debugging the program, and its sources cannot change meanwhile: nothing was written. Stop it first (debug with the action stop), then ask again.'
      : outcome === 'changed' ? 'The source was changed in Mimir while the block waited for the user: nothing was written. Read it again (asm_read) and ask anew.'
      : MCP_READ_ONLY.replace('nothing was done', 'nothing was written');
    return { text: [why, `What was asked for: the ${what}, run:`, ...lines].join('\n'), isError: true };
  }
  const bad = heard.filter(h => h.kind === 'err'), check = mcpWriteCheck(p.write);
  return { text: [
    `${p.isNew ? 'Put in' : 'Updated'} the ${what} in ${p.file} (the user can undo it in the editor with Ctrl+Z):`, ...lines,
    `It writes: ${p.outputs.map(o => `${o.label} (${o.what})`).join(', ')}.`,
    ...(p.adds.length ? [`Added to the project's scripts: ${p.adds.join(', ')} (${p.adds.length > 1 ? 'copies of the templates' : 'a copy of the template'}).`] : []),
    ...(p.warnings.length ? ['Warnings:', ...p.warnings.slice(0, 8).map(w => `  ${one(w, 500)}`)] : []),
    ...printed(p.prints), ...(check ? [check] : []),
    ...(bad.length ? ['Mimir said meanwhile:', ...bad.slice(-8).map(h => `- error: ${one(h.msg, 600)}`)] : []),
    'script_blocks shows the block with its lines; asm_read reads what was written.',
  ].join('\n'), ...(bad.length ? { isError: true } : {}) };
}

/** a script_block call in a line (the activity list) */
export function mcpBlockCallText(input: unknown): string {
  const a = args(input), then = Array.isArray(a.then) ? a.then.map(x => String(args(x).script ?? '?').slice(0, 30)) : [];
  const name = [typeof a.script === 'string' ? a.script.slice(0, 30) : 'the block', ...then].join(' → ');
  return `script_block: ${name} at ${String(a.file ?? '?').slice(0, 40)} line ${typeof a.line === 'number' ? a.line : '?'}`;
}
