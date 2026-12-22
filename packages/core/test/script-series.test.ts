/* Scripts in series in a script block (spec 10.7, Skript i serie): a block's `@then` lines name the scripts that run
 * after its first, each taking what the ones before it gave (`@in name <- output`) to go on working with it; the block
 * writes what the last one gives. Read from the source, checked before anything runs, run one after the other, written
 * back, and in a block of graphics (the Inspector's Then). */
import { describe, expect, it } from 'vitest';
import {
  ANIM_JS, BITMAP_ANIM_JS, CHAR_ANIM_JS, asmApplyLineEdits, asmGfxSeries, asmGfxWrap, asmScriptBlocks, blockChainFeeds, blockChainMulticolor, blockChainRetake, blockChainSources, blockChainTakes, blockTypeTakes, blockWorld, checkAsm, gfxScriptMoves, gfxSeriesInput, gfxSourceInput, parseBlockType, runJs,
  scriptBlockHeadEdits, scriptBlockHeadLines, scriptBlockJob, scriptBlockOutSpec, scriptBlockPrepare, scriptBlockRun, scriptBlockScripts, scriptBlockSeries, scriptBlockSpec, scriptBlockStates,
  type AsmScriptBlock, type BlockRunner, type BlockRunStep, type BlockScript, type ScriptBlockJob, type ScriptEnv, type ScriptLang, type Vfs,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const env: ScriptEnv = { files: [], names: new Map() };

/** a ramp of `count` bytes, `step` apart */
const RAMP: BlockScript = { name: 'ramp', code: 'js', source: lines(
  '// @in  count: byte = 4     // how many',
  '// @in  step: byte = 1',
  '// @out values: byte[count]',
  '// @out size: number',
  'const { count, step } = block.inputs;',
  'block.output("values", Array.from({ length: count }, (_, i) => i * step));',
  'block.output("size", count);',
) };
/** every value of its source `times` times as big */
const SCALE: BlockScript = { name: 'scale', code: 'js', source: lines(
  '// @in  source: byte[] = []',
  '// @in  times: byte = 2',
  '// @out scaled: byte[]',
  'block.output("scaled", [...block.inputs.source].map(v => v * block.inputs.times));',
) };
/** its source the other way round, and as many of them as `count` says */
const TURN: BlockScript = { name: 'turn', code: 'js', source: lines(
  '// @in  source: byte[] = []',
  '// @in  count: byte = 0',
  '// @out table: byte[] table',
  '// @out n: number',
  'const s = [...block.inputs.source].reverse();',
  'block.output("table", block.inputs.count ? s.slice(0, block.inputs.count) : s);',
  'block.output("n", block.inputs.count);',
) };
const ALL = [RAMP, SCALE, TURN];
const find = (list: readonly BlockScript[] = ALL) => (name: string) => list.find(s => s.name === name) ?? null;

const sources = (text: string) => ({ vfs: { 'main.asm': text } as Vfs, main: 'main.asm' });
const jobOf = (text: string, list: readonly BlockScript[] = ALL, lang: ScriptLang = 'kickass') => {
  const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
  const b = asmScriptBlocks(files).blocks[0];
  return scriptBlockJob(world, b, find(list)(b.script)!, find(list));
};
/** the scripts run as the Assembler runs them, and which ran with what */
const runner = (seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = []): BlockRunner => (inputs, _prep, step) => {
  seen.push({ step, inputs });
  const r = runJs(env, { source: step.script.source, pads: [] }, { block: { inputs, outputs: [...step.outputs] } });
  return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
};
const SRC = (head: string[]) => lines('* = $1000', 'start:  rts', ...head, '// @endscript', 'after:  .byte $aa', '');

describe('a script block\'s scripts in series: its lines', () => {
  it('reads @then lines, the inputs after each as that script\'s, and an arrow as what it takes', () => {
    const { blocks, warnings } = asmScriptBlocks([{ path: 'm.asm', text: SRC(['// @script ramp', '// @in count = 6', '// @then scale', '// @in source <- values', '// @in times = 3', '// @then "turn it"', '// @in source<-scaled', '// @out table = tab']) }]);
    expect(warnings).toEqual([]);
    const b = blocks[0];
    expect(b.script).toBe('ramp');
    expect(b.ins).toEqual([{ name: 'count', value: '6', line: 4 }]);
    expect(b.then).toEqual([
      { script: 'scale', line: 5, ins: [{ name: 'times', value: '3', line: 7 }], takes: [{ name: 'source', from: 'values', line: 6 }] },
      { script: 'turn it', line: 8, ins: [], takes: [{ name: 'source', from: 'scaled', line: 9 }] },
    ]);
    expect(b.outs).toEqual([{ name: 'table', label: 'tab', line: 10 }]);
    expect([b.head, b.end, b.last]).toEqual([10, 11, 11]);
    expect(scriptBlockScripts(b)).toEqual(['ramp', 'scale', 'turn it']);
    // (a block of one script has none)
    expect(asmScriptBlocks([{ path: 'm.asm', text: SRC(['// @script ramp', '// @out values = t']) }]).blocks[0].then).toEqual([]);
  });

  it('reads them in 64tass\'s comments too', () => {
    const b = asmScriptBlocks([{ path: 'm.asm', text: lines('; @script ramp', '; @then scale', '; @in source <- values', '; @out scaled = t', '; @endscript') }]).blocks[0];
    expect(b.then).toEqual([{ script: 'scale', line: 2, ins: [], takes: [{ name: 'source', from: 'values', line: 3 }] }]);
  });

  it('says what in them is not understood', () => {
    const w = (head: string[]) => asmScriptBlocks([{ path: 'm.asm', text: SRC(head) }]).warnings.map(x => `${x.line}: ${x.msg}`);
    expect(w(['// @script ramp', '// @in count <- size', '// @out values = t'])[0]).toMatch(/^4: @in count <- …: the first script has no script before it/);
    expect(w(['// @script ramp', '// @then', '// @out values = t'])[0]).toMatch(/^4: @then: the name of the script that runs next is wanted/);
    expect(w(['// @script ramp', '// @then scale', '// @in source <- values', '// @in source = [1]', '// @out scaled = t'])[0]).toBe('6: @in: source is given twice: the first one counts');
    expect(w(['// @script ramp', '// @then scale', '// @in source <- 4+4', '// @out scaled = t'])[0]).toMatch(/^5: @in: write @in name <- output/);
    expect(w(['// @script ramp', '// @then scale', '// @in source', '// @out scaled = t'])[0]).toMatch(/or @in name <- output to take what a script before it gave/);
    expect(asmScriptBlocks([{ path: 'm.asm', text: lines('// @then scale', '// @script ramp', '// @out values = t', '// @endscript') }]).warnings[0].msg).toMatch(/@then outside a script block/);
    const after = asmScriptBlocks([{ path: 'm.asm', text: lines('// @script ramp', '// @out values = t', '// @generated 00000000 00000000', '// @then scale', '// @endscript') }]);
    expect(after.warnings[0].msg).toMatch(/@then after the block's @generated line/);
    expect(after.blocks[0].then).toEqual([]);
  });

  it('writes its head back as it reads it: the scripts in order, values with =, what is taken with <-, the last one\'s outputs', () => {
    const src = SRC(['// @script ramp', '// @in count = 6', '// @then scale', '// @in times = 3', '// @in source <- values', '// @then turn', '// @in source <- scaled', '// @in count <- count', '// @out table = tab']);
    const job = jobOf(src);
    expect(scriptBlockHeadLines(job)).toEqual([
      '// @script ramp', '// @in  count  = 6',
      '// @then scale', '// @in  source <- values', '// @in  times  = 3',
      '// @then turn', '// @in  source <- scaled', '// @in  count  <- count',
      '// @out table  = tab',
    ]);
    // (a block of one script: as it always was)
    expect(scriptBlockHeadLines(jobOf(SRC(['// @script ramp', '// @in count = 6', '// @out values = t', '// @out size = N'])))).toEqual(['// @script ramp', '// @in  count  = 6', '// @out values = t', '// @out size   = N']);
    expect(scriptBlockHeadLines(jobOf(lines('* = $1000', '; @script ramp', '; @then scale', '; @in source <- values', '; @out scaled = t', '; @endscript', ''), ALL, '64tass'))).toEqual(['; @script ramp', '; @then scale', '; @in  source <- values', '; @out scaled = t']);
  });
});

describe('a script block\'s scripts in series: what one can take', () => {
  const t = parseBlockType;
  it('gives a type what another type\'s value can be', () => {
    expect(blockTypeTakes(t('byte'), t('number'))).toBe(true);
    expect(blockTypeTakes(t('byte[]'), t('byte[count] table'))).toBe(true);
    expect(blockTypeTakes(t('word[] lohi'), t('byte[]'))).toBe(true);
    expect(blockTypeTakes(t('sprite[]'), t('sprite[frames] multicolor'))).toBe(true);
    expect(blockTypeTakes(t('sprite[]'), t('sprite'))).toBe(true);
    expect(blockTypeTakes(t('sprite'), t('sprite[]'))).toBe(false);
    expect(blockTypeTakes(t('sprite[]'), t('char[]'))).toBe(false);
    expect(blockTypeTakes(t('byte[]'), t('textsc'))).toBe(false);
    expect(blockTypeTakes(t('textsc[8]'), t('text zero'))).toBe(true);
    expect(blockTypeTakes(t('{ x: byte, y: byte }[]'), t('{ y: word, x: byte }[]'))).toBe(true);
    expect(blockTypeTakes(t('{ x: byte, y: byte }'), t('{ x: byte }'))).toBe(false);
    expect(blockTypeTakes(t('text'), t('code'))).toBe(false);
    expect(blockTypeTakes(t('byte'), t('byte[]'))).toBe(false);
  });

  it('lists what an input can take: the nearest script\'s output of a name, else an input of that name', () => {
    const specs = [RAMP, SCALE].map(s => scriptBlockSpec(s.source, s.code)), turn = scriptBlockSpec(TURN.source, TURN.code);
    const src = turn.inputs[0], count = turn.inputs[1];
    expect(blockChainSources(specs, src).map(c => [c.from, c.step, c.input])).toEqual([['scaled', 1, false], ['values', 0, false], ['source', 1, true]]);
    // (a number: the outputs and inputs that are numbers)
    expect(blockChainSources(specs, count).map(c => [c.from, c.step, c.input])).toEqual([['size', 0, false], ['times', 1, true], ['count', 0, true], ['step', 0, true]]);
  });

  it('gives a script put after others what it takes when nothing says: the graphics or the series, and the numbers of the same name', () => {
    const specs = [RAMP, SCALE].map(s => scriptBlockSpec(s.source, s.code)), turn = scriptBlockSpec(TURN.source, TURN.code);
    expect(blockChainTakes(specs.slice(0, 1), specs[1])).toEqual({ source: 'values' });
    expect(blockChainTakes(specs, turn)).toEqual({ source: 'scaled', count: 'count' });
    // (an input the block gives a value keeps it)
    expect(blockChainTakes(specs, turn, { count: '2' })).toEqual({ source: 'scaled' });
    // the animation templates: a mover after a drawer, and after another mover
    const tpl = (name: string, list = ANIM_JS) => { const x = list.find(a => a.name === name)!; return scriptBlockSpec(x.source, 'js'); };
    expect(blockChainTakes([tpl('anim_star')], tpl('anim_rotate'))).toEqual({ source: 'sprites', frames: 'frames' });
    expect(blockChainTakes([tpl('anim_star'), tpl('anim_rotate')], tpl('anim_flip'))).toEqual({ source: 'sprites', multicolor: 'multicolor', frames: 'frames' });
    const scroll = blockChainTakes([tpl('chars_water', CHAR_ANIM_JS)], tpl('chars_scroll', CHAR_ANIM_JS));
    expect(scroll).toMatchObject({ source: 'chars', colorram: 'colorram', cols: 'cols', rows: 'rows', frames: 'frames' });
    // the ones that invert: the chars and their colours, the tile's size; the bitmap and its cycle
    expect(blockChainTakes([tpl('chars_water', CHAR_ANIM_JS)], tpl('chars_invert', CHAR_ANIM_JS))).toEqual({ source: 'chars', cols: 'cols', rows: 'rows', colorram: 'colorram' });
    const tunnel = tpl('bitmap_tunnel', BITMAP_ANIM_JS), invert = tpl('bitmap_invert', BITMAP_ANIM_JS), takes = blockChainTakes([tunnel], invert);
    expect(takes).toEqual({ source: 'picture', cycle: 'cycle' });
    // the ones that mask take them as their source, never as their mask
    expect(blockChainTakes([tpl('chars_water', CHAR_ANIM_JS)], tpl('chars_mask', CHAR_ANIM_JS))).toEqual({ source: 'chars', cols: 'cols', rows: 'rows', colorram: 'colorram' });
    expect(blockChainTakes([invert], tpl('bitmap_mask', BITMAP_ANIM_JS))).toEqual({ source: 'picture', multicolor: 'multicolor', cycle: 'cycle' });
    expect(blockChainTakes([tpl('anim_star')], tpl('anim_mask'))).toEqual({ source: 'sprites' });
    // a bitmap that is multicolour by its type goes on as one: the input multicolor is to be true (when nothing says)
    expect(blockChainMulticolor([tunnel], invert, takes)).toBe(true);
    expect(blockChainMulticolor([tunnel], invert, takes, { multicolor: 'false' })).toBe(false);
    expect(blockChainMulticolor([tunnel], invert, {})).toBe(false);
    expect(blockChainMulticolor([tpl('anim_star')], tpl('anim_invert'), { source: 'sprites' })).toBe(false);
  });

  it('gives the script after one put between two what the new one gives, and says which scripts can go there', () => {
    const spec = (s: BlockScript) => scriptBlockSpec(s.source, s.code), ramp = spec(RAMP), scale = spec(SCALE), turn = spec(TURN);
    const tpl = (name: string) => { const x = ANIM_JS.find(a => a.name === name)!; return scriptBlockSpec(x.source, 'js'); };
    /** one that gives numbers only: nothing a script after it could go on with */
    const sum = scriptBlockSpec(lines('// @in  source: byte[] = []', '// @out total: number', 'block.output("total", 0);'), 'js');
    // ramp → turn, and scale put between them: turn took the ramp's values and goes on with the scaled ones; the
    // number it took as the ramp was given it stays
    expect(blockChainRetake([ramp, scale], turn, { source: 'values', count: 'count' })).toEqual({ source: 'scaled', count: 'count' });
    // an output of the same name follows by itself (an arrow finds the nearest script that gives the name)
    expect(blockChainRetake([tpl('anim_star'), tpl('anim_rotate')], tpl('anim_flip'), { source: 'sprites', frames: 'frames' })).toEqual({ source: 'sprites', frames: 'frames' });
    // a new script that gives nothing it can take: it keeps what it took, from further back
    expect(blockChainRetake([ramp, sum], turn, { source: 'values' })).toEqual({ source: 'values' });
    // an input with a value of its own is not made to take
    expect(blockChainRetake([ramp, scale], turn, { count: 'count' })).toEqual({ count: 'count' });
    // two inputs of a series: each of the new script's outputs once
    const both = scriptBlockSpec(lines('// @in  a: byte[] = []', '// @in  b: byte[] = []', '// @out c: byte[]', 'block.output("c", []);'), 'js');
    const two = scriptBlockSpec(lines('// @in  source: byte[] = []', '// @out lo: byte[]', '// @out hi: byte[]', 'block.output("lo", []); block.output("hi", []);'), 'js');
    expect(blockChainRetake([ramp, two], both, { a: 'values', b: 'values' })).toEqual({ a: 'lo', b: 'hi' });
    // which scripts can go between: those that give the one after them something more than a number to take
    expect(blockChainFeeds(scale, turn)).toBe(true);
    expect(blockChainFeeds(sum, turn)).toBe(false);
    expect(blockChainFeeds(tpl('anim_rotate'), tpl('anim_flip'))).toBe(true);
    expect(blockChainFeeds(tpl('anim_rotate'), turn)).toBe(false);
  });
});

describe('a script block\'s scripts in series: run', () => {
  it('runs them one after the other, each with what the ones before it gave, and writes what the last one gives', async () => {
    const src = SRC(['// @script ramp', '// @in count = 6', '// @then scale', '// @in source <- values', '// @in times = 3', '// @then turn', '// @in source <- scaled', '// @in count <- count', '// @out table = tab', '// @out n = TAB_N']);
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const { plan, prep, runs } = await scriptBlockRun(jobOf(src), sources(src), runner(seen));
    expect(plan.problems).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(runs).toBe(1);
    // each script once, in order, told which outputs are wanted of it: those a later one takes, the block's of the last
    expect(seen.map(x => [x.step.script.name, x.step.index, x.step.of, x.step.outputs])).toEqual([['ramp', 0, 3, ['values']], ['scale', 1, 3, ['scaled']], ['turn', 2, 3, ['table', 'n']]]);
    expect(seen[1].inputs).toEqual({ times: 3, source: [0, 1, 2, 3, 4, 5] });
    expect(seen[2].inputs).toEqual({ count: 6, source: [0, 3, 6, 9, 12, 15] });
    expect(prep.then?.map(x => x.takes)).toEqual([[{ name: 'source', from: 'values', step: 0, input: false }], [{ name: 'source', from: 'scaled', step: 1, input: false }, { name: 'count', from: 'count', step: 0, input: true }]]);
    expect(scriptBlockOutSpec(prep).outputs.map(p => p.name)).toEqual(['table', 'n']);
    // the lines: the head as it was, the last script's outputs; what the scripts before it gave is not in the source
    const text = plan.newText;
    expect(text).toContain('// @then scale\n// @in  source <- values\n// @in  times  = 3\n// @then turn\n// @in  source <- scaled\n// @in  count  <- count\n// @out table  = tab\n// @out n      = TAB_N\n// @generated ');
    expect(text).toMatch(/\/\/ @block table\ntab:\n\s+\/\/ table: byte\[\] table\n\s+\.byte \$0f, \$0c, \$09, \$06, \$03, \$00\n/);
    expect(text).not.toMatch(/^values:|^scaled:/m);
    const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    expect([...c.asm.mem.subarray(c.names.get('tab')!, c.names.get('tab')! + 6)]).toEqual([15, 12, 9, 6, 3, 0]);
    expect(c.names.get('TAB_N')).toBe(6);
    expect(c.names.has('values')).toBe(false);
    expect(plan.verified).toMatch(/the sources assemble/);
    expect(plan.outputs.map(o => `${o.name} ${o.label}`)).toEqual(['table tab', 'n TAB_N']);
  });

  it('runs with a script put between two: the one after it goes on with what the new one gave', async () => {
    const src = SRC(['// @script ramp', '// @in count = 3', '// @then turn', '// @in source <- values', '// @out table = tab']);
    const job = jobOf(src), spec = (s: BlockScript) => scriptBlockSpec(s.source, s.code), before = [spec(RAMP), spec(SCALE)], next = job.then![0];
    expect((await scriptBlockRun(job, sources(src), runner())).plan.newText).toMatch(/\.byte \$02, \$01, \$00\n/);
    const then = [{ script: SCALE, ins: { times: '3' }, takes: blockChainTakes(before.slice(0, 1), before[1]) }, { ...next, takes: blockChainRetake(before, spec(TURN), next.takes) }];
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const { plan } = await scriptBlockRun({ ...job, then }, sources(src), runner(seen));
    expect(plan.problems).toEqual([]);
    expect(seen.map(x => x.step.script.name)).toEqual(['ramp', 'scale', 'turn']);
    expect(seen[2].inputs.source).toEqual([0, 3, 6]);
    expect(plan.newText).toContain('// @then scale\n// @in  source <- values\n// @in  times  = 3\n// @then turn\n// @in  source <- scaled\n// @out table  = tab\n// @generated ');
    expect(plan.newText).toMatch(/\ntab:\n\s+\/\/ table: byte\[\] table\n\s+\.byte \$06, \$03, \$00\n/);
  });

  it('stands as its scripts and inputs make it, until one of them changes', async () => {
    const src = SRC(['// @script ramp', '// @then scale', '// @in source <- values', '// @out scaled = t']);
    const { plan } = await scriptBlockRun(jobOf(src), sources(src), runner());
    expect(plan.ok).toBe(true);
    const state = (text: string, list: readonly BlockScript[] = ALL) => {
      const files = [{ path: 'main.asm', text }];
      const s = scriptBlockStates(blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass'), asmScriptBlocks(files).blocks, find(list))[0];
      return `${s.state}: ${s.msg}`;
    };
    expect(state(src)).toBe('new: it has not been run yet');
    expect(state(plan.newText)).toBe('ok: as its scripts and their inputs make it');
    // the second script changed, or given another value, or taking something else
    expect(state(plan.newText, [RAMP, { ...SCALE, source: SCALE.source.replace('* block.inputs.times', '+ 1') }])).toBe('stale: a script of the block or an input of the block has changed since it was run: run it again');
    expect(state(plan.newText.replace('// @in  source <- values', '// @in  source <- values\n// @in  times = 5'))).toMatch(/^stale/);
    expect(state(plan.newText, [RAMP])).toMatch(/^broken: no script is called "scale" \(JavaScript or Python, in the project or the library\): the block's \/\/ @then line names it/);
    // run again as it stands: nothing changes
    const again = await scriptBlockRun(jobOf(plan.newText), sources(plan.newText), runner());
    expect(again.plan.newText).toBe(plan.newText);
  });

  it('says what is wrong before anything runs', () => {
    const why = (head: string[], list: readonly BlockScript[] = ALL) => scriptBlockPrepare(jobOf(SRC(head), list)).problems;
    // a script that takes nothing the ones before it give
    expect(why(['// @script ramp', '// @then scale', '// @out scaled = t'])[0]).toBe('the script "scale" takes nothing of what the scripts before it give: an arrow gives an input of it an output of theirs (// @in source <- values)');
    expect(why(['// @script ramp', '// @then turn', '// @in count <- count', '// @out table = t'])[0]).toMatch(/the script "turn" takes nothing of what the scripts before it give/);
    // a name none of them gives, an input it has not, a type that cannot take it
    expect(why(['// @script ramp', '// @then scale', '// @in source <- sine', '// @out scaled = t'])[0]).toBe('the input source of the script "scale" takes "sine" from the scripts before it, and none of them gives an output of that name ("ramp" gives values, size)');
    expect(why(['// @script ramp', '// @then scale', '// @in source <- values', '// @in from <- values', '// @out scaled = t'])[0]).toBe('the script "scale" has no input "from" (it has source, times)');
    expect(why(['// @script ramp', '// @then scale', '// @in source <- size', '// @out scaled = t'])[0]).toBe('the input source of the script "scale" is byte[], and "size" of the script "ramp" is number: it cannot be given that');
    // an input's value that is wrong says whose it is; an output the last script has not
    expect(why(['// @script ramp', '// @then scale', '// @in source <- values', '// @in times = 300', '// @out scaled = t'])[0]).toBe('the input times: 300 is not a byte (0 to 255) (the script "scale")');
    expect(why(['// @script ramp', '// @then scale', '// @in source <- values', '// @out values = t'])[0]).toBe('the script "scale" has no output "values" (it has scaled)');
    // (a block of one script says it as it did)
    expect(why(['// @script ramp', '// @in nope = 1', '// @out values = t'])[0]).toBe('the script has no input "nope" (it has count, step)');
  });

  it('stops where a script stops or gives what the next cannot take, and writes nothing', async () => {
    const go = async (head: string[], list: readonly BlockScript[] = ALL) => { const src = SRC(head), seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = []; const r = await scriptBlockRun(jobOf(src, list), sources(src), runner(seen)); return { ...r, seen: seen.map(x => x.step.script.name), src }; };
    // a value the next script's type does not take: 6 × 60 is no byte... in scale's own output; ramp's 0, 100, 200, 300 not in its own
    const big = await go(['// @script ramp', '// @in step = 50', '// @in count = 6', '// @then scale', '// @in source <- values', '// @in times = 2', '// @out scaled = t']);
    expect(big.plan.ok).toBe(false);
    expect(big.plan.problems[0]).toMatch(/^the script "scale" \(2 of 2\): .*300 is not a byte/);
    expect(big.plan.newText).toBe(big.src);
    // the first stops: the second never runs
    const stops = await go(['// @script ramp', '// @then scale', '// @in source <- values', '// @out scaled = t'], [{ ...RAMP, source: `${RAMP.source}\nthrow new Error("no ramp today");` }, SCALE]);
    expect(stops.seen).toEqual(['ramp']);
    expect(stops.plan.problems[0]).toMatch(/^the script "ramp" \(1 of 2\): .*no ramp today/);
    // the first does not give what the second takes
    const none = await go(['// @script ramp', '// @then scale', '// @in source <- values', '// @out scaled = t'], [{ ...RAMP, source: RAMP.source.replace('block.output("values"', 'if (0) block.output("values"') }, SCALE]);
    expect(none.plan.problems[0]).toBe('the script "ramp" gave no output values, which the input source of the script "scale" takes: block.output("values", …) gives it');
    // what one gives fits the next one's type or the run says whose input it is
    const WORDS: BlockScript = { name: 'words', code: 'js', source: lines('// @out w: word[]', 'block.output("w", [1, 2, 300]);') };
    const fit = await go(['// @script words', '// @then scale', '// @in source <- w', '// @out scaled = t'], [WORDS, SCALE]);
    expect(fit.seen).toEqual(['words']);
    expect(fit.plan.problems[0]).toBe('the input source[2]: 300 is not a byte (0 to 255) (the script "scale" (2 of 2) takes it from w of the script "words", and it is byte[])');
  });

  it('reads a table of the source for a later script too, and runs again when the block\'s own lines move it', async () => {
    // scale's times is the low byte of the address of a label after the block: the block's table moves it (from $1001
    // to $1005), so the scripts run twice, the second time with what the sources with the table in them say
    const src = lines('* = $1000', 'start:  rts', '// @script ramp', '// @then scale', '// @in source <- values', '// @in times = <after', '// @out scaled = tab', '// @endscript', 'after:  .byte 1', '');
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const { plan, runs } = await scriptBlockRun(jobOf(src), sources(src), runner(seen));
    expect(plan.problems).toEqual([]);
    expect(runs).toBe(2);
    expect(seen.map(x => x.step.script.name)).toEqual(['ramp', 'scale', 'ramp', 'scale']);
    expect([seen[1].inputs.times, seen[3].inputs.times]).toEqual([1, 5]);
    const c = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect([...c.asm.mem.subarray(c.names.get('tab')!, c.names.get('tab')! + 4)]).toEqual([0, 5, 10, 15]);
  });
});

/* ---- a block of graphics: the Inspector's Then ---- */

/** `frames` sprites, each a bar as wide as its number */
const BARS: BlockScript = { name: 'bars', code: 'js', source: lines(
  '// @in  frames: byte = 3',
  '// @out sprites: sprite[frames]',
  '// @out count: number',
  'const n = block.inputs.frames, out = [];',
  'for (let f = 0; f < n; f++) out.push(Array.from({ length: 21 }, (_, y) => y === 0 ? "#".repeat(f + 1).padEnd(24, ".") : ".".repeat(24)));',
  'block.output("sprites", out);',
  'block.output("count", n);',
) };
/** the sprites of its source, each row the other way round, and each `twice` over when it says so */
const MIRROR: BlockScript = { name: 'mirror', code: 'js', source: lines(
  '// @in  source: sprite[] = []',
  '// @in  frames: byte = 0',
  '// @in  twice: bool = false',
  '// @out mirrored: sprite[]',
  '// @out total: number',
  'const rev = b => { let r = 0; for (let i = 0; i < 8; i++) r |= ((b >> i) & 1) << (7 - i); return r; };',
  'const out = block.inputs.source.map(s => { const o = s.slice(); for (let y = 0; y < 21; y++) { o[3 * y] = rev(s[3 * y + 2]); o[3 * y + 1] = rev(s[3 * y + 1]); o[3 * y + 2] = rev(s[3 * y]); } return o; });',
  'const all = block.inputs.twice ? [...out, ...out] : out;',
  'block.output("mirrored", all);',
  'block.output("total", all.length);',
) };
const GFX = [BARS, MIRROR];
const GSRC = lines(
  '* = $1000 "code"', 'start:  lda #ship / 64', '        ldx #ship_count', '        rts', '        .align $40',
  '// @block sprite', 'ship:', ...Array.from({ length: 21 }, () => '        .byte %11111111, %00000000, %11111111'), '        .byte $00', '// @end', 'after:  .byte $aa', '',
);

describe('a block of graphics whose scripts run in series', () => {
  /** the block of GSRC given BARS and run: the source */
  const made = async () => {
    const files = [{ path: 'main.asm', text: GSRC }], w = asmGfxWrap(GSRC, 'main.asm', 6, BARS, blockWorld(checkAsm({ 'main.asm': GSRC }, 'main.asm', 'kickass'), files, 'kickass'));
    if ('problem' in w) throw new Error(w.problem);
    const world = blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: w.text }], 'kickass');
    const { plan } = await scriptBlockRun(scriptBlockJob(world, w.block, BARS), sources(w.text), runner());
    const out = GSRC.split('\n');
    out.splice(w.from - 1, w.to - w.from + 1, ...plan.text.replace(/\n$/, '').split('\n'));
    return out.join('\n');
  };
  const now = (text: string) => { const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass'); return { world, b: asmScriptBlocks(files).blocks[0] }; };

  it('knows a script that can go on with graphics of a kind', () => {
    expect(gfxScriptMoves(MIRROR, 'sprite')).toBe(true);
    expect(gfxScriptMoves(BARS, 'sprite')).toBe(false);
    expect(gfxScriptMoves(MIRROR, 'char')).toBe(false);
    // the animations: the four that move a sprite, the five that draw, which join theirs with the ones before, the one that inverts and the one that masks
    expect(ANIM_JS.filter(a => gfxScriptMoves({ source: a.source, code: 'js' }, 'sprite')).map(a => a.name)).toEqual(['anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk', 'anim_rotate', 'anim_zoom', 'anim_flip', 'anim_dissolve', 'anim_invert', 'anim_mask']);
    // (the input before is a series' only: the sprite drawn in a block is not given to it)
    const star = scriptBlockSpec(ANIM_JS[0].source, 'js'), rotate = scriptBlockSpec(ANIM_JS.find(a => a.name === 'anim_rotate')!.source, 'js');
    expect([gfxSourceInput(star, 'sprite'), gfxSeriesInput(star, 'sprite')?.name]).toEqual([null, 'before']);
    expect([gfxSourceInput(rotate, 'sprite')?.name, gfxSeriesInput(rotate, 'sprite')?.name]).toEqual(['source', 'source']);
  });

  it('puts a script after the block\'s own: it takes the sprites, the block keeps its label, and the other outputs get theirs', async () => {
    const text = await made(), { world, b } = now(text);
    expect(b.outs.map(o => `${o.name}=${o.label}`)).toEqual(['sprites=ship', 'count=ship_count']);
    const r = asmGfxSeries(b, world, 'sprite', [{ script: BARS, ins: { frames: '3' } }, { script: MIRROR, ins: {} }], BARS);
    if ('problem' in r) throw new Error(r.problem);
    expect(r.then).toEqual([{ script: MIRROR, ins: {}, takes: { source: 'sprites', frames: 'frames' } }]);
    expect(r.label).toBe('ship');
    expect(r.outs).toEqual({ mirrored: 'ship', total: 'ship_total' });
    // run: the mirrored bars under the block's label, the bars themselves nowhere
    const job = { ...scriptBlockJob(world, b, BARS), ins: r.ins, then: r.then, outs: r.outs };
    const { plan } = await scriptBlockRun(job, sources(text), runner());
    // (the code still names ship_count, which the block no longer writes: said, nothing written)
    expect(plan.ok).toBe(false);
    expect(plan.problems[0]).toMatch(/with the block in them the sources do not assemble/);
    const text2 = text.replace('ldx #ship_count', 'ldx #ship_total'), n2 = now(text2);
    const r2 = asmGfxSeries(n2.b, n2.world, 'sprite', [{ script: BARS, ins: { frames: '3' } }, { script: MIRROR, ins: {} }], BARS);
    if ('problem' in r2) throw new Error(r2.problem);
    const ran = await scriptBlockRun({ ...scriptBlockJob(n2.world, n2.b, BARS), ins: r2.ins, then: r2.then, outs: r2.outs }, sources(text2), runner());
    expect(ran.plan.problems).toEqual([]);
    const out = ran.plan.newText, c = checkAsm({ 'main.asm': out }, 'main.asm', 'kickass');
    expect(out).toContain('// @script bars\n// @in  frames   = 3\n// @then mirror\n// @in  source   <- sprites\n// @in  frames   <- frames\n// @out mirrored = ship\n// @out total    = ship_total\n// @generated ');
    expect(c.ok).toBe(true);
    const ship = c.names.get('ship')!;
    // (bars: 1, 2, 3 pixels from the left of the first row; mirrored: from the right)
    expect([c.asm.mem[ship + 2], c.asm.mem[ship + 64 + 2], c.asm.mem[ship + 128 + 2]]).toEqual([0x01, 0x03, 0x07]);
    expect(c.asm.mem[ship]).toBe(0);
    expect(c.names.get('ship_total')).toBe(3);
    expect(c.names.has('ship_count')).toBe(false);

    // a third after it keeps what the second took; its own takes are the second's outputs, and frames as before
    const n3 = now(out), three = asmGfxSeries(n3.b, n3.world, 'sprite', [{ script: BARS, ins: { frames: '3' } }, { script: MIRROR, ins: {}, takes: { source: 'sprites', frames: 'frames' } }, { script: { ...MIRROR, name: 'mirror2' }, ins: { twice: 'true' } }], MIRROR);
    if ('problem' in three) throw new Error(three.problem);
    expect(three.then.map(x => [x.script.name, x.ins, x.takes])).toEqual([['mirror', {}, { source: 'sprites', frames: 'frames' }], ['mirror2', { twice: 'true' }, { source: 'mirrored', frames: 'frames' }]]);
    expect(three.outs).toEqual({ mirrored: 'ship', total: 'ship_total' });

    // the second taken out again: one script, its own outputs, the label kept
    const back = asmGfxSeries(n3.b, n3.world, 'sprite', [{ script: BARS, ins: { frames: '3' } }], MIRROR);
    if ('problem' in back) throw new Error(back.problem);
    expect(back).toEqual({ ins: { frames: '3' }, then: [], outs: { sprites: 'ship', count: 'ship_count' }, label: 'ship' });
    // its head written anew with them, its lines left as they are
    const edited = asmApplyLineEdits(out, scriptBlockHeadEdits(n3.b, { world: n3.world, script: BARS, ins: back.ins, outs: back.outs, then: back.then }));
    expect(asmScriptBlocks([{ path: 'main.asm', text: edited }]).blocks[0]).toMatchObject({ script: 'bars', then: [], ins: [{ name: 'frames', value: '3' }], outs: [{ name: 'sprites', label: 'ship' }, { name: 'count', label: 'ship_count' }] });
  });

  it('says so when the script put last makes no graphics of the kind, or takes nothing of them', async () => {
    const text = await made(), { world, b } = now(text);
    const no = (s: BlockScript) => { const r = asmGfxSeries(b, world, 'sprite', [{ script: BARS, ins: {} }, { script: s, ins: {} }], BARS); return 'problem' in r ? r.problem : 'ok'; };
    expect(no(SCALE)).toMatch(/^the script "scale" makes no sprites: it declares no output of sprite or sprite\[\]/);
    expect(no({ name: 'chars', code: 'js', source: lines('// @in source: char[] = []', '// @out s: sprite[]', 'block.output("s", []);') })).toMatch(/^the script "chars" can take nothing of what the script "bars" gives \(sprites: sprite\[frames\], count: number\): its inputs are source: char\[\]/);
  });

  it('runs the templates in series: a star drawn, then turned round, then flipped over', async () => {
    const tpl = (name: string): BlockScript => ({ name, code: 'js', source: ANIM_JS.find(a => a.name === name)!.source });
    const star = tpl('anim_star'), rotate = tpl('anim_rotate'), flip = tpl('anim_flip'), list = [star, rotate, flip];
    const files = [{ path: 'main.asm', text: GSRC.replace('        ldx #ship_count\n', '') }], w = asmGfxWrap(files[0].text, 'main.asm', 5, star, blockWorld(checkAsm({ 'main.asm': files[0].text }, 'main.asm', 'kickass'), files, 'kickass'), { frames: '4' });
    if ('problem' in w) throw new Error(w.problem);
    const world = blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: w.text }], 'kickass');
    const s = asmGfxSeries(w.block, world, 'sprite', [{ script: star, ins: w.ins }, { script: rotate, ins: {} }, { script: flip, ins: {} }], star);
    if ('problem' in s) throw new Error(s.problem);
    expect(s.then.map(x => x.takes)).toEqual([{ source: 'sprites', frames: 'frames' }, { source: 'sprites', multicolor: 'multicolor', frames: 'frames' }]);
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const { plan } = await scriptBlockRun({ ...scriptBlockJob(world, w.block, star, find(list)), ins: s.ins, then: s.then, outs: s.outs }, sources(w.text), runner(seen));
    expect(plan.problems).toEqual([]);
    expect(seen.map(x => x.step.script.name)).toEqual(['anim_star', 'anim_rotate', 'anim_flip']);
    // the star's four sprites went into the rotation, its four into the flip; four come out, under the block's label
    expect((seen[1].inputs.source as number[][]).length).toBe(4);
    expect(seen[1].inputs.frames).toBe(4);
    expect((seen[2].inputs.source as number[][]).length).toBe(4);
    expect(plan.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['ship: 4 sprites, 256 bytes', 'ship_count: the constant ship_count = $04']);
    // (not what the star alone gives)
    const alone = runJs(env, { source: star.source, pads: [] }, { block: { inputs: { frames: 4, points: 5, inner: 45, radius: 10, filled: true } } });
    expect(JSON.stringify(seen[1].inputs.source)).toBe(JSON.stringify(alone.block!.outputs.sprites));
    expect(JSON.stringify(seen[2].inputs.source)).not.toBe(JSON.stringify(alone.block!.outputs.sprites));
  });

  it('wires and runs a series for a block that is not in the source yet (Insert block): the last script\'s outputs, the inputs it ran with, and an input the run changed taken as it was run with', async () => {
    const tpl = (name: string): BlockScript => ({ name, code: 'js', source: ANIM_JS.find(a => a.name === name)!.source });
    const star = tpl('anim_star'), rotate = tpl('anim_rotate');
    const text = lines('* = $1000', 'start:  rts', ''), files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass'), files, 'kickass');
    // (no block: only the labels its outputs have are read of it, and it has none)
    const s = asmGfxSeries({ outs: [] } as unknown as AsmScriptBlock, world, 'sprite', [{ script: star, ins: { frames: '4' } }, { script: rotate, ins: { turn: '90' } }], null);
    if ('problem' in s) throw new Error(s.problem);
    expect(s.ins).toEqual({ frames: '4' });
    expect(s.then.map(x => [x.script.name, x.ins, x.takes])).toEqual([['anim_rotate', { turn: '90' }, { source: 'sprites', frames: 'frames' }]]);
    const job: ScriptBlockJob = { world, file: 'main.asm', text, block: null, at: 3, script: star, ins: s.ins, outs: { sprites: 'pv_sprites', count: 'pv_count' }, then: s.then };
    const prep = scriptBlockPrepare(job);
    expect(prep.problems).toEqual([]);
    // its rows: the second script's inputs, those it takes said so
    expect(prep.then![0].info.filter(i => i.takes).map(i => `${i.name} <- ${i.takes!.from}`)).toEqual(['source <- sprites', 'frames <- frames']);
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const r = await scriptBlockSeries(job, prep, runner(seen));
    expect(r.problem ?? null).toBeNull();
    expect(seen.map(x => [x.step.script.name, x.step.outputs])).toEqual([['anim_star', ['sprites']], ['anim_rotate', ['sprites', 'count']]]);
    expect((r.block!.outputs.sprites as number[][]).length).toBe(4);
    expect(r.block!.outputs.count).toBe(4);
    expect([r.inputs!.frames, r.inputs!.turn]).toEqual([4, 90]);
    // the run of the first changes an input (a preview gives it what the block will): the next takes it as it was run with
    const again = await scriptBlockSeries(job, prep, (inputs, pr, step) => { if (step.index === 0) inputs.frames = 2; return runner()(inputs, pr, step); });
    expect((again.block!.outputs.sprites as number[][]).length).toBe(2);
    expect(again.inputs!.frames).toBe(2);
    // a script that stops ends it, and says which
    const stopped = await scriptBlockSeries(job, prep, (_i, _p, step) => (step.index === 1 ? { problem: 'it stopped' } : runner()(_i, _p, step)));
    expect(stopped.block ?? null).toBeNull();
    expect(stopped.problem).toContain('the script "anim_rotate" (2 of 2): it stopped');
  });

  it('runs two that draw in series: a star, then an explosion over it; the star alone is not given the block\'s drawn sprite', async () => {
    const tpl = (name: string): BlockScript => ({ name, code: 'js', source: ANIM_JS.find(a => a.name === name)!.source });
    const star = tpl('anim_star'), boom = tpl('anim_explosion'), list = [star, boom];
    const files = [{ path: 'main.asm', text: GSRC.replace('        ldx #ship_count\n', '') }], w = asmGfxWrap(files[0].text, 'main.asm', 5, star, blockWorld(checkAsm({ 'main.asm': files[0].text }, 'main.asm', 'kickass'), files, 'kickass'), { frames: '4' });
    if ('problem' in w) throw new Error(w.problem);
    // (the star draws its own: nothing of the block is kept for it, and its before is not given)
    expect([w.kept, w.ins]).toEqual([null, { frames: '4' }]);
    const world = blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: w.text }], 'kickass');
    const s = asmGfxSeries(w.block, world, 'sprite', [{ script: star, ins: w.ins }, { script: boom, ins: {} }], star);
    if ('problem' in s) throw new Error(s.problem);
    // its sprites into the explosion's before, and as many frames; how it joins is its own (not the star's)
    expect(s.then).toEqual([{ script: boom, ins: {}, takes: { frames: 'frames', before: 'sprites' } }]);
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const run = async (join: string | null) => (await scriptBlockRun({ ...scriptBlockJob(world, w.block, star, find(list)), ins: s.ins, then: join ? [{ ...s.then[0], ins: { join: `"${join}"` } }] : s.then, outs: s.outs }, sources(w.text), runner(seen))).plan;
    const over = await run(null);
    expect(over.problems).toEqual([]);
    expect(seen.map(x => x.step.script.name)).toEqual(['anim_star', 'anim_explosion']);
    expect((seen[1].inputs.before as number[][]).length).toBe(4);
    expect(over.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['ship: 4 sprites, 256 bytes', 'ship_count: the constant ship_count = $04']);
    // after: the star's four, then the explosion's four
    const after = await run('after');
    expect(after.problems).toEqual([]);
    expect(after.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['ship: 8 sprites, 512 bytes', 'ship_count: the constant ship_count = $08']);
  });

  it('inverts what the script before made: a star, then the sprites inverted (EOR), a sprite for each of the star\'s', async () => {
    const tpl = (name: string): BlockScript => ({ name, code: 'js', source: ANIM_JS.find(a => a.name === name)!.source });
    const star = tpl('anim_star'), invert = tpl('anim_invert'), list = [star, invert];
    const files = [{ path: 'main.asm', text: GSRC.replace('        ldx #ship_count\n', '') }], w = asmGfxWrap(files[0].text, 'main.asm', 5, star, blockWorld(checkAsm({ 'main.asm': files[0].text }, 'main.asm', 'kickass'), files, 'kickass'), { frames: '4' });
    if ('problem' in w) throw new Error(w.problem);
    const world = blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: w.text }], 'kickass');
    const s = asmGfxSeries(w.block, world, 'sprite', [{ script: star, ins: w.ins }, { script: invert, ins: {} }], star);
    if ('problem' in s) throw new Error(s.problem);
    // the star's sprites into its source; its mask is its own
    expect(s.then).toEqual([{ script: invert, ins: {}, takes: { source: 'sprites' } }]);
    const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
    const run = async (ins: Record<string, string>) => (await scriptBlockRun({ ...scriptBlockJob(world, w.block, star, find(list)), ins: s.ins, then: [{ ...s.then[0], ins }], outs: s.outs }, sources(w.text), runner(seen))).plan;
    const plan = await run({});
    expect(plan.problems).toEqual([]);
    expect(seen.map(x => x.step.script.name)).toEqual(['anim_star', 'anim_invert']);
    expect(plan.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['ship: 4 sprites, 256 bytes', 'ship_count: the constant ship_count = $04']);
    // each byte of the star's sprites the other way round
    const made = seen[1].inputs.source as number[][], bytes = (text: string) => [...text.matchAll(/%([01]{8})\b/g)].map(m => parseInt(m[1], 2));
    const lines = plan.text.split('\n').filter(l => /\.byte/.test(l)).join('\n');
    expect(bytes(lines).slice(0, 63)).toEqual(made[0].slice(0, 63).map(v => v ^ 0xff));
    // a mask of its own: only those bits
    const half = await run({ mask: '$0f0f' });
    expect(half.problems).toEqual([]);
    expect(bytes(half.text.split('\n').filter(l => /\.byte/.test(l)).join('\n')).slice(0, 63)).toEqual(made[0].slice(0, 63).map(v => v ^ 0x0f));
    // the mask is a word, a byte for every other row: a checkerboard over the star (three bytes a row)
    const checker = await run({ mask: '$aa55' });
    expect(checker.problems).toEqual([]);
    expect(bytes(checker.text.split('\n').filter(l => /\.byte/.test(l)).join('\n')).slice(0, 63)).toEqual(made[0].slice(0, 63).map((v, i) => v ^ (Math.floor(i / 3) & 1 ? 0x55 : 0xaa)));
  });

  it('inverts chars and a bitmap a script before made: the colours and the colour cycle go on, and a multicolour bitmap stays marked multicolor', async () => {
    const tpl = (name: string, of: readonly { name: string; source: string }[]): BlockScript => ({ name, code: 'js', source: of.find(a => a.name === name)!.source });
    const series = async (src: string, mark: number, gfx: 'char' | 'bitmap', first: BlockScript, last: BlockScript, given: Record<string, string>) => {
      const files = [{ path: 'main.asm', text: src }], w = asmGfxWrap(src, 'main.asm', mark, first, blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'), files, 'kickass'), given);
      if ('problem' in w) throw new Error(w.problem);
      const world = blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: w.text }], 'kickass');
      const s = asmGfxSeries(w.block, world, gfx, [{ script: first, ins: w.ins }, { script: last, ins: {} }], first);
      if ('problem' in s) throw new Error(s.problem);
      const seen: { step: BlockRunStep; inputs: Record<string, unknown> }[] = [];
      const { plan } = await scriptBlockRun({ ...scriptBlockJob(world, w.block, first, find([first, last])), ins: s.ins, then: s.then, outs: s.outs }, sources(w.text), runner(seen));
      return { s, seen, plan };
    };
    // chars: the waves, 2 frames of 2 × 1 chars, then inverted: 4 chars, the waves' colours with them
    const font = lines('* = $1000 "code"', 'start:  rts', '        .align $800', '// @block charset', 'font:   .fill 16, 0', '// @end', '');
    const c = await series(font, 4, 'char', tpl('chars_water', CHAR_ANIM_JS), tpl('chars_invert', CHAR_ANIM_JS), { frames: '2' });
    expect(c.s.then[0]).toMatchObject({ ins: {}, takes: { source: 'chars', cols: 'cols', rows: 'rows', colorram: 'colorram' } });
    expect(c.plan.problems).toEqual([]);
    expect(c.plan.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['font: 4 chars, 32 bytes', 'font_count: the constant font_count = $02', 'font_tile: the constant font_tile = $02', expect.stringMatching(/^font_colorram: /)]);
    // (a char a line of 8 bytes: each the waves' byte the other way round; the colours a tile a frame, as the waves gave them)
    const water = c.seen[1].inputs.source as number[][], tints = c.seen[1].inputs.colorram as number[];
    const hex = (label: string) => { const l = c.plan.text.split('\n'), at = l.indexOf(`${label}:`); return [...l.slice(at, l.indexOf('// @end', at)).map(x => x.replace(/\/\/.*$/, '')).join('\n').matchAll(/\$([0-9a-f]{2})\b/g)].map(m => parseInt(m[1], 16)); };
    expect(hex('font')).toEqual(water.flat().map(v => v ^ 0xff));
    expect(tints).toHaveLength(4);
    expect(hex('font_colorram')).toEqual(tints);
    // a bitmap: a tunnel, multicolour by its type, then inverted: the block is marked multicolor still, its cycle its own
    const pic = lines('* = $1000 "code"', 'start:  rts', '* = $2000 "pic"', '// @block bitmap', 'pic:    .fill 8000, 0', '// @end', '');
    const b = await series(pic, 4, 'bitmap', tpl('bitmap_tunnel', BITMAP_ANIM_JS), tpl('bitmap_invert', BITMAP_ANIM_JS), {});
    expect(b.s.then[0]).toMatchObject({ ins: { multicolor: 'true' }, takes: { source: 'picture', cycle: 'cycle' } });
    expect(b.plan.problems).toEqual([]);
    expect(b.plan.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['pic: a bitmap, multicolour, 8000 bytes', expect.stringMatching(/^pic_cycle: /)]);
    expect(b.plan.text).toContain('// @block bitmap multicolor');
    expect(b.seen[1].inputs.multicolor).toBe(true);
    const tunnel = (b.seen[1].inputs.source as number[][])[0];
    expect(tunnel.length).toBe(8000);
    expect(b.seen[1].inputs.cycle).toHaveLength(12);
  });
});
