/* script_blocks and script_block, the MCP tools for an Assembler project's script blocks (spec 13.11): what a client is
 * told of the blocks and the scripts a block can call, how script_block's arguments become a block's job (a new block,
 * one changed, scripts in series wired as the dialog wires them, a template added), and what a run comes to: the
 * change to the file the user is shown, and the answers. The scripts are run here as the Assembler runs them. */
import { describe, expect, it } from 'vitest';
import {
  ANIM_JS, ANIM_PY, MCP_BLOCK_TOOLS, MCP_TOOLS, asmScriptBlocks, blockWorld, checkAsm, mcpBlockAnswer, mcpBlockAsk, mcpBlockFind, mcpBlockJob, mcpBlockPlan, mcpCallText, mcpScriptBlocks, mcpTool, runJs,
  scriptBlockRun, scriptBlockStates,
  type BlockRunner, type McpBlockAsk, type McpBlockJob, type McpBlockPlan, type McpBlockScript, type ScriptAssemblerData, type ScriptEnv, type Vfs,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const env: ScriptEnv = { files: [], names: new Map() };

/** a script of the project: a table of steps, with a bool, a text and a number that are each one of a few */
const PICK: McpBlockScript = { name: 'pick', code: 'js', from: 'project', source: lines(
  '// @about A table of steps: so many values, so far apart',
  '// @in  mirror: bool = false                      // the table the other way round',
  '// @in  how:    text of over|cut|after = "over"   // how it is joined',
  '// @in  step:   byte of 1|2|4|8 = 2               // how far apart the values are',
  '// @in  count:  byte = 4                          // how many values',
  '// @out table:  byte[] table                      // the values',
  '// @out size:   number                            // how many there are',
  'const { mirror, how, step, count } = block.inputs;',
  'let t = Array.from({ length: count }, (_, i) => i * step);',
  'if (mirror) t.reverse();',
  'if (how === "after") t.push(0);',
  'block.output("table", t);',
  'block.output("size", t.length);',
  'print(t.length + " values");',
) };
/** a script of the library that goes on with a table: every value doubled */
const TWICE: McpBlockScript = { name: 'twice', code: 'js', from: 'library', source: lines(
  '// @about A table with every value doubled',
  '// @in  source: byte[] = [1, 2]   // the table to start from',
  '// @in  count:  byte = 4          // how many of them',
  '// @out table:  byte[] table      // the values, doubled',
  'block.output("table", block.inputs.source.slice(0, block.inputs.count).map(v => v * 2));',
) };
/** one that declares no output: no block can call it */
const NOTE: McpBlockScript = { name: 'note', code: 'js', from: 'project', source: 'print("hello");' };
const TEMPLATES: McpBlockScript[] = [...ANIM_JS, ...ANIM_PY].map(t => ({ name: t.name, source: t.source, code: t.code as 'js' | 'py', from: 'template' as const, title: t.title }));
const SCRIPTS: McpBlockScript[] = [PICK, NOTE, TWICE, ...TEMPLATES];

const BASE = lines('* = $1000', '.const WIDE = 1', 'start:  rts', 'after:  .byte $aa', '');
const worldOf = (text: string) => { const files = [{ path: 'main.asm', text }]; return { world: blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass'), files }; };
const dataOf = (text: string): ScriptAssemblerData => ({ name: 'demo', lang: 'kickass', main: 'main.asm', args: [], files: { 'main.asm': text } as Vfs, paths: [{ path: 'main.asm', size: text.length }], outside: {}, caret: null, selection: null });
const ask = (o: Record<string, unknown>): McpBlockAsk => { const a = mcpBlockAsk({ file: 'main.asm', ...o }); if ('error' in a) throw new Error(a.error); return a; };
const job = (text: string, o: Record<string, unknown>): McpBlockJob => { const j = mcpBlockJob(worldOf(text).world, ask(o), SCRIPTS); if ('error' in j) throw new Error(j.error); return j; };
const why = (text: string, o: Record<string, unknown>): string => { const j = mcpBlockJob(worldOf(text).world, ask(o), SCRIPTS); return 'error' in j ? j.error : ''; };
/** the block's scripts run as the Assembler runs them */
const run = async (text: string, made: McpBlockJob) => {
  const prints: string[] = [];
  const runner: BlockRunner = (inputs, _prep, step) => {
    const r = runJs(env, { source: step.script.source, pads: [] }, { block: { inputs, outputs: [...step.outputs] } });
    prints.push(...(r.prints ?? []));
    return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
  };
  const { plan } = await scriptBlockRun(made.job, { vfs: { 'main.asm': text } as Vfs, main: 'main.asm' }, runner);
  return { plan, prints };
};
/** asked, run and made the change the user is shown */
const made = async (text: string, o: Record<string, unknown>) => {
  const j = job(text, o), r = await run(text, j);
  return { j, r, p: mcpBlockPlan(dataOf(text), j, r.plan, r.prints, typeof o.reason === 'string' ? o.reason : '') };
};
const flat = (s: string) => s.replace(/ +/g, ' ');

describe('the tools', () => {
  it('are the two after it: one that reads, one that changes the project\'s files', () => {
    expect(MCP_BLOCK_TOOLS.map(t => t.name)).toEqual(['script_blocks', 'script_block']);
    expect(MCP_TOOLS).toHaveLength(26);
    expect(MCP_TOOLS.slice(18, 20)).toEqual([...MCP_BLOCK_TOOLS]);
    const read = mcpTool('script_blocks')!, write = mcpTool('script_block')!;
    expect([read.write, read.act, write.write, write.act]).toEqual([undefined, undefined, true, undefined]);
    expect(Object.keys((read.inputSchema as { properties: object }).properties)).toEqual(['script', 'language', 'gives']);
    expect(write.inputSchema).toMatchObject({ type: 'object', additionalProperties: false, required: ['file', 'line'] });
    expect(Object.keys((write.inputSchema as { properties: object }).properties)).toEqual(['file', 'line', 'script', 'language', 'inputs', 'then', 'outputs', 'reason']);
    expect(mcpCallText('script_block', { file: 'main.asm', line: 12, script: 'anim_star', then: [{ script: 'anim_invert' }] })).toBe('script_block: anim_star → anim_invert at main.asm line 12');
    expect(mcpCallText('script_block', { file: 'main.asm', line: 3 })).toBe('script_block: the block at main.asm line 3');
    expect(mcpCallText('script_blocks', { script: 'pick' })).toBe('script_blocks: script pick');
  });
});

describe('script_blocks', () => {
  const WITH = lines('* = $1000', 'start:  rts', '// @script pick', '// @in step = 4', '// @then twice', '// @in source <- table', '// @out table = steps', '// @endscript', 'after:  .byte $aa', '');
  const ctx = (text: string) => { const { world, files } = worldOf(text); return { asm: true, folder: true, scripts: SCRIPTS, blocks: scriptBlockStates(world, asmScriptBlocks(files).blocks, n => mcpBlockFind(SCRIPTS, n)) }; };

  it('needs an Assembler project with a folder', () => {
    expect(mcpScriptBlocks({ asm: false, folder: false, blocks: [], scripts: [] })).toMatchObject({ isError: true, text: expect.stringContaining('the project open is a re-assembled program') });
    expect(mcpScriptBlocks({ asm: true, folder: false, blocks: [], scripts: [] })).toMatchObject({ isError: true, text: expect.stringContaining('has no folder open yet') });
  });

  it('lists the blocks as they stand and the scripts a block can call: the project\'s, the library\'s, the templates once', () => {
    const none = mcpScriptBlocks(ctx(BASE)).text;
    expect(none).toContain('The sources have no script block yet (script_block puts one in).');
    const t = mcpScriptBlocks(ctx(WITH)).text;
    expect(t).toContain('Script blocks in the sources (1):\n- main.asm lines 3–8: pick → twice · not run yet');
    expect(t).toContain('    inputs: step = 4; twice: source <- table\n    outputs: table = steps');
    expect(t).toContain('Scripts of the project a block can call (1):\n- pick (JavaScript): A table of steps: so many values, so far apart · gives table: byte[] table, size: number');
    expect(t).toContain('Scripts of the script library (1):\n- twice (JavaScript): A table with every value doubled · gives table: byte[] table');
    expect(t).toContain(`Templates (a copy is added to the project when a block calls one) (${ANIM_JS.length}):`);
    expect(t).toContain('- anim_star (JavaScript and Python): Sprite animation: spinning star · gives sprites: sprite[], count: number');
    // (a script with no output is not one a block can call)
    expect(t).not.toContain('- note ');
    expect(t.match(/- anim_star /g)).toHaveLength(1);
  });

  it('lists only the scripts that give what is asked for', () => {
    const sprites = mcpScriptBlocks(ctx(WITH), { gives: 'sprite' }).text;
    expect(sprites).not.toContain('Script blocks in the sources');
    expect(sprites).not.toContain('- pick ');
    expect(sprites).toContain('- anim_invert (JavaScript and Python)');
    const tables = mcpScriptBlocks(ctx(WITH), { gives: 'table' }).text;
    expect(tables).toContain('- pick (JavaScript)');
    expect(tables).not.toContain('anim_star');
    expect(mcpScriptBlocks(ctx(WITH), { gives: 'code' }).text).toBe('No script gives code.');
  });

  it('says what one script takes and gives: types, own values, alternatives, and who calls it', () => {
    const t = mcpScriptBlocks(ctx(WITH), { script: 'pick' }).text;
    expect(t).toContain('pick · JavaScript · from the project\nAbout: A table of steps: so many values, so far apart\nInputs (4):');
    expect(t).toContain('- mirror: bool = false · one of true, false · the table the other way round');
    expect(t).toContain('- how: text of over|cut|after = "over" · one of "over", "cut", "after" · how it is joined');
    expect(t).toContain('- step: byte of 1|2|4|8 = 2 · one of 1, 2, 4, 8 · how far apart the values are');
    expect(t).toContain('- count: byte = 4 · how many values');
    expect(t).toContain('Outputs (2):\n- table: byte[] table · the values\n- size: number · how many there are');
    expect(t).toContain('Called by 1 block: main.asm line 3');
    // a template, in the language asked for
    const star = mcpScriptBlocks(ctx(BASE), { script: 'anim_star', language: 'python' }).text;
    expect(star).toContain('anim_star · Python · a template (Sprite animation: spinning star), also in JavaScript: a copy is added to the project when a block calls it');
    expect(star).toContain('- join: text of over|cut|after = "over" · one of "over", "cut", "after"');
    expect(mcpScriptBlocks(ctx(BASE), { script: 'anim_star' }).text).toContain('anim_star · JavaScript · a template');
    expect(mcpScriptBlocks(ctx(BASE), { script: 'note' }).text).toContain('It declares no output (// @out name: type): a block cannot call it.');
    expect(mcpScriptBlocks(ctx(BASE), { script: 'star' })).toMatchObject({ isError: true, text: expect.stringMatching(/^No script is called "star".* Like it: anim_star\./) });
  });
});

describe('script_block\'s arguments', () => {
  it('are read: values as the source writes them, numbers and booleans too', () => {
    expect(ask({ line: 4, script: ' pick ', language: 'python', inputs: { mirror: true, step: 8, how: '"after"', count: ' WIDE*2 ', gone: null, none: '' }, outputs: { table: 'steps', size: null }, reason: '  a  ramp ' })).toEqual({
      file: 'main.asm', line: 4, script: 'pick', code: 'py', ins: { mirror: 'true', step: '8', how: '"after"', count: 'WIDE*2', gone: null, none: null }, then: null, outs: { table: 'steps', size: null }, reason: 'a ramp',
    });
    expect(ask({ file: '.\\src\\main.asm', line: 1 })).toMatchObject({ file: 'src/main.asm', script: null, code: null, ins: null, then: null, outs: null });
    expect(ask({ line: 1, script: 'a', then: [{ script: 'b', inputs: { mask: '$f0' }, takes: { source: ' sprites ' } }, { script: 'c' }] }).then).toEqual([
      { script: 'b', code: null, ins: { mask: '$f0' }, takes: { source: 'sprites' } }, { script: 'c', code: null, ins: {}, takes: null },
    ]);
    expect(ask({ line: 1, script: 'a', then: [] }).then).toEqual([]);
  });

  it('say how they are given wrongly', () => {
    const bad = (o: unknown) => { const a = mcpBlockAsk(o); return 'error' in a ? a.error : ''; };
    expect(bad({ line: 1 })).toBe('file: the source is missing: a path in the project\'s folder, as "main.asm". Nothing was run.');
    expect(bad({ file: 'main.asm' })).toContain('line: a line of the source is missing');
    expect(bad({ file: 'main.asm', line: 0 })).toContain('line: a line of the source is missing');
    expect(bad({ file: 'main.asm', line: 1, script: '' })).toContain('script: a script\'s name is missing');
    expect(bad({ file: 'main.asm', line: 1, inputs: [1] })).toContain('inputs: the values by the inputs\' names');
    expect(bad({ file: 'main.asm', line: 1, inputs: { a: [1, 2] } })).toContain('inputs.a: a value is written as text, as in the source');
    expect(bad({ file: 'main.asm', line: 1, inputs: { a: '1\n2' } })).toContain('inputs.a: a value is one line of the source');
    expect(bad({ file: 'main.asm', line: 1, then: { script: 'b' } })).toContain('then: a list of the scripts that run after the first');
    expect(bad({ file: 'main.asm', line: 1, then: [{}] })).toContain('then 1: script: a script\'s name is missing');
    expect(bad({ file: 'main.asm', line: 1, then: [{ script: 'b', takes: { source: 3 } }] })).toContain('then 1: takes.source: the name of an output');
    expect(bad({ file: 'main.asm', line: 1, then: Array.from({ length: 9 }, () => ({ script: 'b' })) })).toContain('then: at most 8 scripts after the first');
    expect(bad({ file: 'main.asm', line: 1, outputs: { table: '2steps' } })).toContain('outputs.table: "2steps" is no label');
    expect(bad({ file: 'main.asm', line: 1, outputs: { table: 3 } })).toContain('outputs.table: a label is a name');
  });
});

describe('a block\'s job', () => {
  it('a new block: before the line given, every output under a label of its own name, the inputs as given', () => {
    const j = job(BASE, { line: 4, script: 'pick', inputs: { step: 8, how: '"after"' } });
    expect(j).toMatchObject({ name: 'pick', isNew: true, line: 4, adds: [] });
    expect(j.job).toMatchObject({ file: 'main.asm', block: null, at: 4, script: { name: 'pick', code: 'js' }, ins: { step: '8', how: '"after"' }, outs: { table: 'table', size: 'size' } });
    expect(j.job.then).toBeUndefined();
    // labels given, an output left out, and a name the sources have is not taken again
    expect(job(BASE, { line: 5, script: 'pick', outputs: { table: 'steps', size: null } }).job.outs).toEqual({ table: 'steps' });
    expect(job(lines('* = $1000', 'table:  .byte 1', ''), { line: 3, script: 'pick' }).job.outs).toEqual({ table: 'table_2', size: 'size' });
  });

  it('says why there is none', () => {
    expect(why(BASE, { file: 'other.asm', line: 1, script: 'pick' })).toBe('file: the project has no source "other.asm" (its sources: main.asm). Nothing was run.');
    expect(why(BASE, { line: 9, script: 'pick' })).toContain('line: main.asm has 4 lines: a new block goes in before line 1 to 5 (5: at the end)');
    expect(why(BASE, { line: 2 })).toContain('script: line 2 of main.asm is in no script block, so a new one goes in before it: name its script');
    expect(why(BASE, { line: 2, script: 'nothing' })).toContain('script: no script is called "nothing"');
    expect(why(BASE, { line: 2, script: 'note' })).toContain('the script note declares no output');
    expect(why(BASE, { line: 2, script: 'pick', inputs: { speed: 3 } })).toContain('inputs: the script pick has no input "speed" (it has mirror, how, step, count)');
    expect(why(BASE, { line: 2, script: 'pick', outputs: { wave: 'w' } })).toContain('outputs: the script pick has no output "wave" (it has table, size)');
    expect(why(BASE, { line: 2, script: 'pick', outputs: { table: null, size: null } })).toContain('outputs: no output is left to write');
    expect(why(BASE, { line: 2, script: 'pick', then: [{ script: 'twice', inputs: { size: 1 } }] })).toContain('then 1: the script twice has no input "size" (it has source, count)');
    expect(why(BASE, { line: 2, script: 'pick', then: [{ script: 'twice', inputs: { source: '[1]' }, takes: { source: 'table' } }] })).toContain('then 1: the input source is given a value and takes one');
  });

  it('scripts in series are wired as the dialog wires them; what is said of an input counts first', () => {
    const j = job(BASE, { line: 4, script: 'pick', then: [{ script: 'twice' }] });
    expect(j.name).toBe('pick → twice');
    // (the table of the script just before it, and the number of the same name)
    expect(j.job.then).toEqual([{ script: { name: 'twice', source: TWICE.source, code: 'js' }, ins: {}, takes: { source: 'table', count: 'count' } }]);
    expect(j.job.outs).toEqual({ table: 'table' });
    const own = job(BASE, { line: 4, script: 'pick', then: [{ script: 'twice', inputs: { count: 2 } }] });
    expect(own.job.then![0]).toMatchObject({ ins: { count: '2' }, takes: { source: 'table' } });
    // templates: added to the project with the block, in the language asked for; sprites go on to the next
    const star = job(BASE, { line: 4, script: 'anim_star', language: 'python', then: [{ script: 'anim_invert', inputs: { mask: '$f0' } }] });
    expect(star.adds.map(s => [s.name, s.code])).toEqual([['anim_star', 'py'], ['anim_invert', 'js']]);
    expect(star.job.then![0]).toMatchObject({ ins: { mask: '$f0' }, takes: { source: 'sprites' } });
    expect(star.job.outs).toEqual({ sprites: 'sprites', count: 'count' });
  });

  it('a block that is there: what is not given stays, a value null goes, the series is kept or given anew', async () => {
    const first = await made(BASE, { line: 4, script: 'pick', inputs: { step: 8, mirror: 'WIDE' }, then: [{ script: 'twice' }], outputs: { table: 'steps' } });
    if (!('write' in first.p)) throw new Error('not written');
    const text = first.r.plan.newText, at = text.split('\n').findIndex(l => /@script pick/.test(l)) + 1;
    // any line of the block: run again as it is
    const again = job(text, { line: at + 2 });
    expect(again).toMatchObject({ name: 'pick → twice', isNew: false, line: at, adds: [] });
    expect(again.job.ins).toEqual({ mirror: 'WIDE', step: '8' });
    expect(again.job.then).toEqual([{ script: { name: 'twice', source: TWICE.source, code: 'js' }, ins: {}, takes: { source: 'table', count: 'count' } }]);
    expect(again.job.outs).toEqual({ table: 'steps' });
    expect((await run(text, again)).plan.newText).toBe(text);
    // an input changed, one taken away
    expect(job(text, { line: at, inputs: { step: 4, mirror: null, how: '"after"' } }).job.ins).toEqual({ step: '4', how: '"after"' });
    // the series taken away: another last script, and the block's label stays with the output of the same name
    const alone = job(text, { line: at, then: [] });
    expect(alone.name).toBe('pick');
    expect(alone.job.then).toBeUndefined();
    expect(alone.job.outs).toEqual({ table: 'steps', size: 'size' });
    // the only output of its kind takes the label the only one of that kind had (a table under another name)
    const RAMP: McpBlockScript = { name: 'ramp', code: 'js', from: 'project', source: lines('// @in  source: byte[] = [1]', '// @out ramp: byte[] table', '// @out top: number', 'block.output("ramp", block.inputs.source); block.output("top", 1);') };
    const other = mcpBlockJob(worldOf(text).world, ask({ line: at, then: [{ script: 'ramp' }] }), [...SCRIPTS, RAMP]);
    expect('error' in other ? other.error : other.job.outs).toEqual({ ramp: 'steps', top: 'top' });
    // a label given counts first
    expect(job(text, { line: at, then: [], outputs: { table: 'wave', size: null } }).job.outs).toEqual({ table: 'wave' });
    // another first script: its own inputs only
    expect(job(text, { line: at, script: 'twice', then: [] }).job.ins).toEqual({});
  });
});

describe('a block\'s run', () => {
  it('is the change to its file, shown as asm_write\'s is, and the answer says what was written', async () => {
    const { p } = await made(BASE, { line: 4, script: 'pick', inputs: { step: 8, how: '"after"' }, outputs: { table: 'steps', size: 'STEPS' }, reason: 'a ramp for the scroller' });
    if (!('write' in p)) throw new Error(JSON.stringify(p));
    expect(p).toMatchObject({ name: 'pick', isNew: true, file: 'main.asm', line: 4, adds: [], prints: ['5 values'] });
    expect(p.outputs.map(o => o.label)).toEqual(['steps', 'STEPS']);
    expect(p.write.reason).toBe('a ramp for the scroller');
    expect(p.write.writes.map(w => [w.path, w.isNew])).toEqual([['main.asm', false]]);
    expect(p.write.shown[0]).toMatchObject({ path: 'main.asm', isNew: false, removed: 0 });
    expect(p.write.shown[0].hunks).toHaveLength(1);
    expect(p.write.check).toMatchObject({ was: true, ok: true });
    const text = p.write.writes[0].text;
    expect(flat(text)).toContain('\n// @script pick\n// @in how = "after"\n// @in step = 8\n// @out table = steps\n// @out size = STEPS\n// @generated ');
    expect(text).toContain('        .byte $00, $08, $10, $18, $00\n');
    expect(text.endsWith('after:  .byte $aa\n')).toBe(true);
    const done = mcpBlockAnswer(p, 'done');
    expect(done.isError).toBeUndefined();
    expect(done.text).toContain('Put in the script block pick in main.asm (the user can undo it in the editor with Ctrl+Z):');
    expect(done.text).toMatch(/It writes: steps \(.*\), STEPS \(.*\)\./);
    expect(done.text).toContain('The scripts printed:\n  5 values');
    expect(done.text).toContain('With the changes the sources assemble.');
  });

  it('a series runs each script in its turn; a template\'s copy is said to be added', async () => {
    const { p } = await made(BASE, { line: 4, script: 'pick', then: [{ script: 'twice' }], outputs: { table: 'steps' } });
    if (!('write' in p)) throw new Error(JSON.stringify(p));
    expect(p.name).toBe('pick → twice');
    expect(flat(p.write.writes[0].text)).toContain('\n// @script pick\n// @then twice\n// @in source <- table\n// @in count <- count\n// @out table = steps\n');
    expect(p.write.writes[0].text).toContain('        .byte $00, $04, $08, $0c\n');
    const star = await made(lines('* = $2000', 'after:  .byte $aa', ''), { line: 2, script: 'anim_star', inputs: { frames: 2 }, then: [{ script: 'anim_invert' }], outputs: { sprites: 'ship', count: 'ship_count' } });
    if (!('write' in star.p)) throw new Error(JSON.stringify(star.p));
    expect(star.p.adds).toEqual(['anim_star', 'anim_invert']);
    expect(flat(star.p.write.writes[0].text)).toContain('\n// @script anim_star\n// @in frames = 2\n// @then anim_invert\n// @in source <- sprites\n// @out sprites = ship\n// @out count = ship_count\n');
    expect(star.p.write.writes[0].text).toContain('// @block sprite');
    const said = mcpBlockAnswer(star.p, 'done').text;
    expect(said).toContain('Put in the script block anim_star → anim_invert in main.asm');
    expect(said).toContain('Added to the project\'s scripts: anim_star, anim_invert (copies of the templates).');
  });

  it('writes nothing when a value does not fit, and says so; a block as it was changes nothing', async () => {
    const bad = await made(BASE, { line: 4, script: 'pick', inputs: { count: 300 } });
    expect(bad.p).toMatchObject({ error: expect.stringMatching(/^The script block pick was not written: .*count/) });
    const ok = await made(BASE, { line: 4, script: 'pick' });
    if (!('write' in ok.p)) throw new Error('not written');
    const text = ok.r.plan.newText, same = await made(text, { line: text.split('\n').findIndex(l => /@script pick/.test(l)) + 1 });
    expect(same.p).toMatchObject({ same: expect.stringMatching(/^The script block pick \(main\.asm line \d+\) is as its script and inputs make it: nothing changed\./) });
  });

  it('answers when the lines were not written', async () => {
    const { p } = await made(BASE, { line: 4, script: 'pick' });
    const plan = p as McpBlockPlan;
    expect(mcpBlockAnswer(plan, 'declined')).toMatchObject({ isError: true, text: expect.stringMatching(/^The user declined the block in Mimir: nothing was written\..*\nWhat was asked for: the script block pick, run:\n- main\.asm: /s) });
    expect(mcpBlockAnswer(plan, 'changed').text).toContain('The source was changed in Mimir while the block waited for the user');
    expect(mcpBlockAnswer(plan, 'debugging').text).toContain('The Assembler is debugging the program');
    expect(mcpBlockAnswer(plan, 'readonly').text).toContain('read only');
    expect(mcpBlockAnswer(plan, 'done', [{ kind: 'err', msg: 'The file could not be written' }])).toMatchObject({ isError: true, text: expect.stringContaining('- error: The file could not be written') });
  });
});
