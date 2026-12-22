/* A script block copied (the Assembler's Copy…, spec 10.7): the same script and inputs right after it, under labels of
 * its own made from the name the user gives. */
import { describe, expect, it } from 'vitest';
import { asmScriptBlocks, blockWorld, checkAsm, runJs, scriptBlockCopy, scriptBlockCopyLabels, scriptBlockCopyName, scriptBlockJob, scriptBlockRun, type BlockScript, type ScriptLang } from '../src';

const lines = (...l: string[]) => l.join('\n');
const RAMP: BlockScript = { name: 'ramp', code: 'js', source: lines('// @in  n: byte = 4', '// @out table: byte[]', '// @out count: number', 'block.output("table", Array.from({ length: block.inputs.n }, (_, i) => i * 2));', 'block.output("count", block.inputs.n);') };
const SRC = lines('BasicUpstart2(start)', '.const LEN = 3', 'start:  lda bar', '        rts', '', '// @script ramp', '// @in  n = LEN', '// @out table = bar', '// @out count = bar_count', '// @endscript');
const outs = (...labels: string[]) => ({ outs: labels.map((label, i) => ({ name: `o${i}`, label, line: i + 1 })) });

const jobOf = (text: string, lang: ScriptLang = 'kickass') => {
  const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
  return scriptBlockJob(world, asmScriptBlocks(files).blocks[0], RAMP);
};
const run = (text: string, job: ReturnType<typeof jobOf>) => scriptBlockRun(job, { vfs: { 'main.asm': text }, main: 'main.asm' }, inputs => {
  const r = runJs({ files: [], names: new Map() }, { source: RAMP.source, pads: [] }, { block: { inputs } });
  return { block: r.block ?? null, problem: r.error?.msg ?? null };
});

describe('a script block copied', () => {
  it('names every output from the one name', () => {
    expect(scriptBlockCopyLabels(outs('bar', 'bar_count'), 'glow')).toEqual({ o0: 'glow', o1: 'glow_count' });
    // (the name the others start with, wherever it is; a label that does not is put after the new name)
    expect(scriptBlockCopyLabels(outs('bar_count', 'bar', 'bar_lo'), 'glow')).toEqual({ o0: 'glow_count', o1: 'glow', o2: 'glow_lo' });
    expect(scriptBlockCopyLabels(outs('sine', 'size'), 'cosine')).toEqual({ o0: 'cosine', o1: 'cosine_size' });
  });

  it('offers the next free number, past names other blocks are to write', () => {
    const files = [{ path: 'main.asm', text: lines('sine: .byte 1', 'sine_2: .byte 1', 'sine_3_lo: .byte 1', '// @script x', '// @out t = sine_4', '// @endscript') }];
    const w = blockWorld(null, files, 'kickass');
    expect(scriptBlockCopyName(w, outs('sine'))).toBe('sine_5');
    expect(scriptBlockCopyName(w, outs('sine_2'))).toBe('sine_5');
    expect(scriptBlockCopyName(w, outs('wave_9', 'wave_9_count'))).toBe('wave_10');
  });

  it('says why a name cannot be used', () => {
    const job = jobOf(SRC), why = (n: string) => scriptBlockCopy(job, n).problem;
    expect(why('glow')).toBeNull();
    expect(why('')).toBe('give the copy a name');
    expect(why('my name')).toMatch(/^"my name" is no label/);
    expect(why('lda')).toMatch(/is no label/);
    expect(why('start')).toBe('the sources have the name start already (main.asm line 3)');
    // (the original's own label, also before it has been run)
    expect(why('bar')).toBe('the sources have the name bar already (main.asm line 6)');
    expect(scriptBlockCopy(jobOf(SRC.replace('\n// @endscript', '')), 'glow').problem).toMatch(/no @endscript/);
  });

  it('is a new block after the original, which stays as it was, with the same inputs and its own tables', async () => {
    const first = await run(SRC, jobOf(SRC));
    expect(first.plan.problems).toEqual([]);
    const text = first.plan.newText, c = scriptBlockCopy(jobOf(text), 'glow');
    expect(c.problem).toBeNull();
    const { plan } = await run(text, c.job);
    expect(plan.problems).toEqual([]);
    expect(plan.newText.startsWith(`${text}\n`)).toBe(true);
    expect(plan.newText.slice(text.length + 1).replace(/ +/g, ' ').split('\n').slice(0, 4)).toEqual(['// @script ramp', '// @in n = LEN', '// @out table = glow', '// @out count = glow_count']);
    const blocks = asmScriptBlocks([{ path: 'main.asm', text: plan.newText }]).blocks;
    expect(blocks.map(b => b.outs.map(o => o.label))).toEqual([['bar', 'bar_count'], ['glow', 'glow_count']]);
    const ch = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(ch.ok).toBe(true);
    for (const n of ['bar', 'glow']) expect([...ch.asm.mem.subarray(ch.names.get(n)!, ch.names.get(n)! + 3)]).toEqual([0, 2, 4]);
    expect(ch.names.get('glow_count')).toBe(3);
  });
});
