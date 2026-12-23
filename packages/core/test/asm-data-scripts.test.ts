/* Blocks that are no graphics made by a script (spec 10.7, Skript för alla blocktyper): music, data, a table, text, words
 * and a fill given a script in the Inspector, which has the block's own data as its input, kept in the source as
 * label_base; the block's mark stays what it was; and the scripts to start from. */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import {
  JS_TEMPLATES, asmBlockMarks, asmBlockText, asmDataGives, asmDataPut, asmDataShape, asmDataSwitch, asmDataWrap, asmGfxSeries, asmGfxSwitch, asmScriptBlocks, blockWorld, checkAsm, dataScriptStarter, isBlockGfx, madeScriptFits, gfxScriptMoves, gfxSourceInput, gfxOutputs,
  runJs, runPy, scriptBlockCopy, scriptBlockJob, scriptBlockRun, scriptBlockSpec, scriptBlockStates, type AsmDataKind, type AsmDataWrap, type BlockScript, type ScriptBlockJob, type ScriptEnv, type ScriptLang, type TextEncoding,
} from '../src';

const env: ScriptEnv = { files: [], names: new Map() };
const js = (name: string, ...source: string[]): BlockScript => ({ name, source: source.join('\n'), code: 'js' });
const world = (text: string, lang: ScriptLang = 'kickass') => blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), [{ path: 'main.asm', text }], lang);
const markLine = (text: string, n = 0) => asmBlockMarks([{ path: 'main.asm', text }]).marks[n].line;
const wrapOf = (text: string, s: BlockScript, lang: ScriptLang = 'kickass', given: Record<string, string> = {}, mark = markLine(text)) =>
  asmDataWrap(text, 'main.asm', mark, s, world(text, lang), { vfs: { 'main.asm': text }, main: 'main.asm' }, given);
const ok = (w: ReturnType<typeof wrapOf>): AsmDataWrap => { if ('problem' in w) throw new Error(w.problem); return w; };
const runner = async (job: ScriptBlockJob, text: string) => (await scriptBlockRun(job, { vfs: { 'main.asm': text }, main: 'main.asm' }, async (inputs, _p, step) => {
  const o = { block: { inputs, outputs: [...step.outputs] } }, sc = { source: step.script.source, lang: 'kickass' as const, code: step.script.code ?? 'js', pads: [] }, r = step.script.code === 'py' ? runPy(env, sc, o) : runJs(env, sc, o);
  return { block: r.block ?? null, problem: r.error?.msg ?? null };
})).plan;
const give = async (text: string, s: BlockScript, lang: ScriptLang = 'kickass', given: Record<string, string> = {}, mark = markLine(text)) => {
  const w = ok(wrapOf(text, s, lang, given, mark)), plan = await runner(scriptBlockJob(world(w.text, lang), w.block, s), w.text);
  expect(plan.problems).toEqual([]);
  return { w, plan, text: plan.newText };
};
const bytesAt = (text: string, label: string, n: number, lang: ScriptLang = 'kickass') => { const c = checkAsm({ 'main.asm': text }, 'main.asm', lang); expect(c.problems).toEqual([]); const a = c.names.get(label)!; return [...c.asm.mem.slice(a, a + n)]; };

const HEAD = '* = $0810 "Main"\nstart:  ldx tab\n        rts\n\n';
const TABLE = `${HEAD}// @block table\ntab:\n        .byte 1, 2, 3\n        .byte 4\n// @end\nafter:  .byte $55\n`;
const XOR = js('xor', '// @in  data: byte[]', '// @in mask: byte = $ff', '// @out data: byte[]', 'block.output("data", block.inputs.data.map(b => b ^ block.inputs.mask));');

describe('which scripts make a block that is no graphics, and what they are given', () => {
  const T = Object.fromEntries(JS_TEMPLATES.map(t => [t.name, { source: t.source, code: t.code ?? 'js' } as const]));
  it('takes scripts that give a series, not those that draw', () => {
    for (const k of ['data', 'table', 'words', 'fill'] as const) {
      expect(madeScriptFits(T.waveform, k)).toBe(true);
      expect(madeScriptFits(T.anim_star, k)).toBe(false);
      expect(madeScriptFits(T.screen_plasma, k)).toBe(false);
      expect(madeScriptFits(T.code_unrolled, k)).toBe(false);
    }
    expect(madeScriptFits(T.waveform, 'music')).toBe(false);
    expect(madeScriptFits(T.table_sine, 'text')).toBe(false);
    expect(madeScriptFits(XOR, 'text')).toBe(true);
    expect(madeScriptFits(XOR, 'sprite')).toBe(false);
    expect(gfxScriptMoves(XOR, 'music')).toBe(true);
  });
  it('gives the data to data, else source, else the first open series without a value', () => {
    const src = (...l: string[]) => gfxSourceInput(scriptBlockSpec(l.join('\n'), 'js'), 'data')?.name ?? null;
    expect(src('// @in a: byte[]', '// @in source: byte[]', '// @in data: byte[]')).toBe('data');
    expect(src('// @in a: byte[]', '// @in source: byte[] = []')).toBe('source');
    expect(src('// @in n: byte = 1', '// @in c: byte[4]', '// @in h: byte[] = [1]', '// @in a: byte[] = []')).toBe('a');
    expect(src('// @in c: byte[4]', '// @in t: text = "A"')).toBe(null);
  });
  it('puts words first for words and texts first for a text', () => {
    const s = scriptBlockSpec('// @out a: byte[]\n// @out b: word[]\n// @out c: text\n// @out d: word[] lohi\n// @in data: byte[]', 'js');
    expect(gfxOutputs(s, 'data')[0].name).toBe('a');
    expect(gfxOutputs(s, 'words')[0].name).toBe('b');
    expect(gfxOutputs(s, 'text')[0].name).toBe('c');
    expect(gfxOutputs(s, 'data').some(p => p.name === 'd')).toBe(false);
  });
});

describe('a block given a script', () => {
  it('keeps the block\'s data as label_base after it, and runs from it each time', async () => {
    const { w, text } = await give(TABLE, XOR);
    expect(w).toMatchObject({ label: 'tab', kept: 'tab_base', ins: { data: 'tab_base' }, outs: { data: 'tab' } });
    expect(bytesAt(text, 'tab', 4)).toEqual([0xfe, 0xfd, 0xfc, 0xfb]);
    expect(bytesAt(text, 'tab_base', 4)).toEqual([1, 2, 3, 4]);
    expect(bytesAt(text, 'after', 1)).toEqual([0x55]);
    // (the block stays where it was, and what it is)
    expect(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass').names.get('tab')).toBe(checkAsm({ 'main.asm': TABLE }, 'main.asm', 'kickass').names.get('tab'));
    expect(asmBlockMarks([{ path: 'main.asm', text }]).marks.map(m => m.kind)).toEqual(['table', 'table']);
    const b = asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0], W = world(text);
    expect(scriptBlockStates(W, [b], () => XOR)[0].state).toBe('ok');
    const again = await runner(scriptBlockJob(W, b, XOR), text);
    expect(again.newText).toBe(text);
    // (the copy changed: the block says it is to be run)
    const changed = text.replace('.byte 1, 2, 3', '.byte 1, 2, 9'), cb = asmScriptBlocks([{ path: 'main.asm', text: changed }]).blocks[0];
    expect(scriptBlockStates(world(changed), [cb], () => XOR)[0].state).toBe('stale');
  });

  it('in 64tass', async () => {
    const src = '* = $0810\nstart   ldx tab\n        rts\n\n; @block data\ntab\n        .byte 1, 2, 3\n; @end\n';
    const { text } = await give(src, XOR, '64tass');
    expect(bytesAt(text, 'tab', 3, '64tass')).toEqual([0xfe, 0xfd, 0xfc]);
    expect(bytesAt(text, 'tab_base', 3, '64tass')).toEqual([1, 2, 3]);
  });

  it('keeps music music with its init and play, and its place; the copy is data', async () => {
    const src = `${HEAD.replace('tab', '#0')}* = $1000 "Music"\n// @block music init=$1000 play=$1003\ntune:\n        .byte $4c, $06, $10, $60, $60, $60, $60\n// @end\n`;
    const { text } = await give(src, XOR, 'kickass', { mask: '0' });
    const marks = asmBlockMarks([{ path: 'main.asm', text }]).marks;
    expect(marks.map(m => [m.kind, m.props])).toEqual([['music', { init: 0x1000, play: 0x1003 }], ['data', {}]]);
    expect(checkAsm({ 'main.asm': text }, 'main.asm', 'kickass').names.get('tune')).toBe(0x1000);
    // (and after another run, and in a copy of the block)
    const b = asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0], job = scriptBlockJob(world(text), b, XOR);
    const again = await runner({ ...job, ins: { ...job.ins, mask: '1' } }, text);
    expect(again.newText).toContain('// @block music init=$1000 play=$1003');
    const cp = scriptBlockCopy(job, 'tune2');
    expect(cp.problem).toBe(null);
    expect((await runner(cp.job, text)).text).toContain('// @block music init=$1000 play=$1003');
  });

  it('puts the copy at the end of the file where there is no room after the block, else writes small data out, else says why', async () => {
    const tight = (rest: string) => `* = $2000\n// @block data\ntab:\n        .byte 1, 2, 3, 4\n// @end\n* = $2004\nnext:   lda tab\n        rts\n${rest}`;
    const a = await give(tight(''), XOR);
    expect(a.w.data).toMatchObject({ value: 'tab_base', bytes: 4 });
    expect(a.text.indexOf('tab_base:')).toBeGreaterThan(a.text.indexOf('next:'));
    const b = await give(tight('* = $fffc\n        .word next, next\n'), XOR);
    expect(b.w).toMatchObject({ kept: null, ins: { data: '[$01, $02, $03, $04]' } });
    expect(bytesAt(b.text, 'tab', 4)).toEqual([0xfe, 0xfd, 0xfc, 0xfb]);
    const big = `* = $2000\n// @block fill\ntab:\n        .fill 2000, 7\n// @end\n* = $2000 + 2000\nnext:   lda tab\n        rts\n* = $fffc\n        .word next, next\n`;
    expect(wrapOf(big, XOR)).toMatchObject({ problem: expect.stringMatching(/no place for a copy of its 2000 bytes/) });
  });

  it('gives a block without a label one, and reads a block with labels and expressions in it', async () => {
    const src = `${HEAD.replace('tab', '#0')}// @block words\n        .word start, start + 1\n// @end\n`;
    const W = js('words', '// @in data: word[]', '// @out n: number', '// @out data: word[]', 'block.output("n", block.inputs.data.length); block.output("data", [...block.inputs.data].reverse());');
    const { w, text } = await give(src, W);
    expect(w.outs).toEqual({ n: 'data_n', data: 'data' });
    expect(bytesAt(text, 'data', 4)).toEqual([0x11, 8, 0x10, 8]);
    expect(text).toMatch(/\/\/ @block words\ndata:\n/);
    // (the copy follows the program, as its lines are the source's)
    expect(text).toMatch(/data_base:\n {8}\.word start, start \+ 1/);
    // two labels: the second is not defined twice
    const two = `${HEAD}// @block data\ntab:    .byte 1, 2\nmore:   .byte 3\n// @end\n`;
    const r = await give(two, XOR);
    expect(bytesAt(r.text, 'tab', 3)).toEqual([0xfe, 0xfd, 0xfc]);
  });

  it('keeps bytes an instruction is among by their count', async () => {
    const src = `${HEAD}// @block data\ntab:    .byte 1, 2\n        lda #3\n        .byte 4\n// @end\n`;
    expect((await give(src, XOR)).w.data).toMatchObject({ value: 'tab_base[5]' });
  });

  it('inside a scope reads the copy by the scope\'s name', async () => {
    const src = '* = $2000\nstart:  rts\nmain: {\n        lda tab\n        rts\n// @block data\ntab:    .byte 1, 2\n// @end\n}\n';
    const { w } = await give(src, XOR);
    expect(w.ins.data).toBe('main.tab_base');
  });

  it('is given a table made by a script that takes nothing with nothing kept, and only that table and its constants', async () => {
    const s = js('gen', '// @out a: byte[]', '// @out b: byte[]', '// @out size: number', 'block.output("a", [9]); block.output("b", [8]); block.output("size", 1);');
    const { w, text } = await give(TABLE, s);
    expect(w).toMatchObject({ kept: null, data: null, outs: { a: 'tab', size: 'tab_size' } });
    expect(bytesAt(text, 'tab', 1)).toEqual([9]);
    expect(text).toContain('// @block table\ntab:');
  });

  it('says what keeps it from being given one', () => {
    const no = (text: string, s = XOR) => { const w = wrapOf(text, s); return 'problem' in w ? w.problem : 'ok'; };
    expect(no(TABLE.replace('// @end\n', ''))).toMatch(/has no \/\/ @end/);
    expect(no(TABLE.replace('ldx tab', 'ldx nothere'))).toMatch(/does not assemble .*cannot be read for the script's input data/);
    expect(no(TABLE, js('star', '// @out s: sprite[]'))).toMatch(/makes no values: it declares no output that is a series of numbers, records or a text \(\/\/ @out data: byte\[\]\)/);
  });
});

describe('another script, and scripts in series', () => {
  it('gives the new script the same data, by the name it takes it', async () => {
    const { text } = await give(TABLE, XOR), W = world(text), b = asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0];
    const rev = js('rev', '// @in source: byte[] = []', '// @out out: byte[]', 'block.output("out", [...block.inputs.source].reverse());');
    const r = asmGfxSwitch(b, W, rev, 'table', XOR);
    expect(r).toEqual({ outs: { out: 'tab' }, label: 'tab', ins: { source: 'tab_base' } });
    if ('problem' in r) return;
    const plan = await runner({ ...scriptBlockJob(W, b, rev), ins: r.ins, outs: r.outs }, text);
    expect(plan.problems).toEqual([]);
    expect(plan.newText).toContain('// @block table\ntab:');
    expect(bytesAt(plan.newText, 'tab', 4)).toEqual([4, 3, 2, 1]);
  });
  it('after a script that takes nothing the new one gets what the block has now', async () => {
    const gen = js('gen', '// @out a: byte[]', 'block.output("a", [9, 8]);'), { text } = await give(TABLE, gen);
    const b = asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0];
    const r = asmDataSwitch(text, b, markLine(text), 'table', XOR, gen, world(text), { vfs: { 'main.asm': text }, main: 'main.asm' });
    if ('problem' in r) throw new Error(r.problem);
    expect(r).toMatchObject({ ins: { data: 'tab_base' }, outs: { data: 'tab' }, data: { bytes: 2 } });
    const plan = await runner({ ...scriptBlockJob(world(r.text), asmScriptBlocks([{ path: 'main.asm', text: r.text }]).blocks[0], XOR), ins: r.ins, outs: r.outs }, r.text);
    expect(plan.problems).toEqual([]);
    expect(bytesAt(plan.newText, 'tab', 2)).toEqual([0xf6, 0xf7]);
    expect(bytesAt(plan.newText, 'tab_base', 2)).toEqual([9, 8]);
  });
  it('goes on with what the one before gave', async () => {
    const { text } = await give(TABLE, XOR), W = world(text), b = asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0];
    const twice = js('twice', '// @in data: byte[]', '// @out data: byte[]', 'block.output("data", block.inputs.data.flatMap(v => [v, v]));');
    const c = asmGfxSeries(b, W, 'table', [{ script: XOR, ins: { data: 'tab_base' } }, { script: twice, ins: {} }], XOR);
    if ('problem' in c) throw new Error(c.problem);
    expect(c.then[0].takes).toEqual({ data: 'data' });
    const plan = await runner({ ...scriptBlockJob(W, b, XOR), ins: c.ins, outs: c.outs, then: c.then }, text);
    expect(plan.problems).toEqual([]);
    expect(bytesAt(plan.newText, 'tab', 8)).toEqual([0xfe, 0xfe, 0xfd, 0xfd, 0xfc, 0xfc, 0xfb, 0xfb]);
  });
});

describe('a block that goes in with a script (Insert block)', () => {
  const run = (inputs: Record<string, unknown>, _p: unknown, step: { script: BlockScript; outputs: readonly string[] }) => {
    const r = runJs(env, { source: step.script.source, lang: 'kickass', code: 'js', pads: [] }, { block: { inputs, outputs: [...step.outputs] } });
    return { block: r.block ?? null, problem: r.error?.msg ?? null };
  };
  const put = (lines: string, s: BlockScript, o: { at?: number; text?: string; given?: Record<string, string>; more?: { script: BlockScript; ins: Record<string, string> }[]; bins?: Record<string, Uint8Array>; lang?: ScriptLang } = {}) => {
    const text = o.text ?? HEAD, lang = o.lang ?? 'kickass';
    return asmDataPut({ text, file: 'main.asm', at: o.at ?? 5, lines }, s, world(text, lang), { vfs: { 'main.asm': text, ...o.bins }, main: 'main.asm' }, o.given, o.more);
  };
  const done = async (p: ReturnType<typeof put>) => { if ('problem' in p) throw new Error(p.problem); const g = await asmDataGives(p, run); if ('problem' in g) throw new Error(g.problem); return { p, g }; };
  const ZERO = js('sum', '// @in  data: byte[]', '// @out data: byte[]', 'block.output("data", block.inputs.data.map(b => b & 15));');

  it('says the lines and the bytes the source will have, the block not in it', async () => {
    // (the block written by its name, the program using it does not assemble before it is there)
    const lines = asmBlockText({ kind: 'table', lang: 'kickass', name: 'tab', bytes: Uint8Array.of(1, 2, 3), at: null }).text;
    const { p, g } = await done(put(lines, XOR, { given: { mask: '$f0' } }));
    expect([...g.bytes]).toEqual([0xf1, 0xf2, 0xf3]);
    expect(g.lines[0]).toBe('// @block table');
    expect(g.lines[1]).toBe('tab:');
    expect(g.lines.at(-1)).toBe('// @end');
    expect(p.data).toMatchObject({ label: 'tab_base', bytes: 3 });
    expect(p.job.ins).toEqual({ data: 'tab_base', mask: '$f0' });
    // the same as the block in the source given the script
    const now = await give(p.job.text.replace(/\/\/ @script[^]*?(?=\/\/ @block)/, '').replace(/\/\/ @endscript\n\n\/\/ @block table\ntab_base:[^]*$/, ''), XOR, 'kickass', { mask: '$f0' });
    expect(now.plan.text).toBe((await scriptBlockRun(p.job, p.sources, run)).plan.text);
  });
  it('runs scripts in series, the last one\'s output the block', async () => {
    const lines = asmBlockText({ kind: 'data', lang: 'kickass', name: 'tab', bytes: Uint8Array.of(0x12, 0x34), at: null }).text;
    const { p, g } = await done(put(lines, XOR, { more: [{ script: ZERO, ins: {} }] }));
    expect([...g.bytes]).toEqual([0x0d, 0x0b]);
    expect(p.job.then).toMatchObject([{ takes: { data: 'data' } }]);
  });
  it('reads a file the block imports that is not in the project yet, a text as a text, and music at its address', async () => {
    const data = asmBlockText({ kind: 'data', lang: 'kickass', name: 'tab', bytes: Uint8Array.of(1, 2), at: null, file: { path: 'data/tab.bin', offset: 0 } }).text;
    expect(data).toContain('.import binary "data/tab.bin"');
    expect('problem' in put(data, XOR)).toBe(true);
    expect([...(await done(put(data, XOR, { bins: { 'data/tab.bin': Uint8Array.of(1, 2) } }))).g.bytes]).toEqual([0xfe, 0xfd]);
    const text = asmBlockText({ kind: 'text', lang: 'kickass', name: 'tab', bytes: Uint8Array.of(1, 2), at: null, enc: 'screen', end: 'none', texts: [Uint8Array.of(1, 2)], encBefore: 'petscii_upper' }).text;
    const rev = js('rev', '// @in data: textsc', '// @out data: textsc', 'block.output("data", [...block.inputs.data].reverse().join(""));');
    const g = (await done(put(text, rev))).g;
    expect([...g.bytes]).toEqual([2, 1]);
    expect(g.lines.join('\n')).toContain('.text "');
  });
  it('fills a block a script makes without its data, and says what cannot be', async () => {
    const lines = asmBlockText({ kind: 'table', lang: 'kickass', name: 'tab', bytes: new Uint8Array(4), at: null }).text;
    const five = js('five', '// @out t: byte[] table', 'block.output("t", [5, 6, 7]);');
    const { p, g } = await done(put(lines, five));
    expect(p.data).toBe(null);
    expect([...g.bytes]).toEqual([5, 6, 7]);
    const stop = put(lines, js('stop', '// @in data: byte[]', '// @out data: byte[]', 'throw new Error("no such table");'));
    if ('problem' in stop) throw new Error(stop.problem);
    expect((await asmDataGives(stop, run) as { problem: string }).problem).toContain('no such table');
    expect((put(lines, XOR, { text: '* = $0810\n        lda (\n\n' }) as { problem: string }).problem).toContain('does not assemble');
    expect((put(lines, js('gfx', '// @out f: sprite[]')) as { problem: string }).problem).toContain('makes no values');
  });
});

describe('the scripts to start from', () => {
  beforeAll(() => loadPython(), 180_000);
  const CASES: [AsmDataKind, string, string, string, TextEncoding | null, Record<string, string>, number[]][] = [
    ['data', 'data', '.byte 1, 2, 3', 'byte[]', null, { add: '1', mask: '$80' }, [0x82, 0x83, 0x84]],
    ['table', 'table', '.byte 1, 2, 3', 'byte[]', null, { add: '-2' }, [255, 0, 1]],
    ['fill', 'fill', '.fill 4, $20', 'byte[]', null, { mask: '1' }, [0x21, 0x21, 0x21, 0x21]],
    ['words', 'words', '.word $1000, $20ff', 'word[]', null, { add: '1' }, [1, 0x10, 0, 0x21]],
    ['music', 'music init=$2000', '.byte $4c, 0, $20', 'byte[]', null, { at: '1', value: '7' }, [0x4c, 7, 0x20]],
    ['text', 'text petscii', '.byte $48, $49', 'text', 'petscii', { reverse: 'true' }, [0x49, 0x48]],
    ['text', 'text screen', '.byte 8, 9, 0, 1, 2, 0', 'textsc zero[]', 'screen', { reverse: 'true' }, [9, 8, 0, 2, 1, 0]],
    ['text', 'text petscii', '.byte $93, $41', 'byte[]', 'petscii', { add: '1' }, [0x94, 0x42]],
  ];
  for (const code of ['js', 'py'] as const) it(`give the block's data back as it is, and changed as an input says (${code})`, async () => {
    for (const [kind, mark, row, shape, enc, ins, want] of CASES) {
      const src = `* = $1000\nstart:  rts\n* = $2000\n// @block ${mark}\nblk:\n        ${row}\n// @end\n`;
      const plain = bytesAt(src, 'blk', want.length);
      expect(asmDataShape(kind, enc, Uint8Array.from(plain)), row).toBe(shape);
      const t = dataScriptStarter(kind, code, shape), s: BlockScript = { name: t.name, source: t.source, code }, spec = scriptBlockSpec(t.source, code);
      expect(spec.problems).toEqual([]);
      expect(isBlockGfx(kind) || gfxScriptMoves(s, kind)).toBe(true);
      const a = await give(src, s);
      expect(bytesAt(a.text, 'blk', want.length), `${kind} ${row}`).toEqual(plain);
      expect(a.text).toContain(`// @block ${mark}\nblk:`);
      expect(bytesAt((await give(src, s, 'kickass', ins)).text, 'blk', want.length), `${kind} ${row}`).toEqual(want);
    }
  }, 60_000);
});
