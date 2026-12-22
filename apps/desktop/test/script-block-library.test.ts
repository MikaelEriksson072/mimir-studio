/* What a script block of an Assembler source has written, for the library (spec 10.7, Skriptblock → Till biblioteket):
 * each output that is something the library keeps, with its label and its bytes. */
import { describe, expect, it } from 'vitest';
import { asmScriptBlocks, blockWorld, checkAsm, runJs, scriptBlockJob, scriptBlockRun, type BlockScript, type ScriptLang } from '@mimir/core';
import { asmScriptDrafts, type AsmGfxPart, type LibraryDraft } from '../src/lib/library-draft';

const SCRIPT: BlockScript = { name: 'all', code: 'js', source: [
  '// @out ship: sprite[2] multicolor', '// @out font: char[]', '// @out bars: byte[] colours 4 a line', '// @out wave: word[] lohi', '// @out rows: word[] table', '// @out sine: byte[] table',
  '// @out hello: text', '// @out scr: screen', '// @out count: number',
  'block.output("ship", [Array(64).fill(1), Array(64).fill(2)]);', 'block.output("font", [[1, 2, 3, 4, 5, 6, 7, 8]]);', 'block.output("bars", [6, 14, 3, 1, 1, 3, 14, 6]);',
  'block.output("wave", [0x0102, 0x0304, 0x0506]);', 'block.output("rows", [0x0400, 0x0428]);', 'block.output("sine", [20, 30, 40]);', 'block.output("hello", "HELLO");', 'block.output("scr", Array(1000).fill(32));', 'block.output("count", 2);',
].join('\n') };

async function made(lang: ScriptLang) {
  const cm = lang === '64tass' ? ';' : '//', outs = ['ship', 'font', 'bars', 'wave', 'rows', 'sine', 'hello', 'scr', 'count'];
  const src = ['* = $1000', lang === '64tass' ? 'start' : 'start:', '        rts', '', `${cm} @block table`, lang === '64tass' ? 'mine' : 'mine:', '        .byte 1, 2, 3', `${cm} @end`, '', `${cm} @script all`, ...outs.map(n => `${cm} @out ${n} = my_${n}`), `${cm} @endscript`, ''].join('\n');
  const files = [{ path: 'main.asm', text: src }], world = blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', lang), files, lang);
  const job = scriptBlockJob(world, asmScriptBlocks(files).blocks[0], SCRIPT);
  const { plan } = await scriptBlockRun(job, { vfs: { 'main.asm': src }, main: 'main.asm' }, inputs => {
    const r = runJs({ files: [], names: new Map() }, { source: SCRIPT.source, pads: [] }, { block: { inputs } });
    return Promise.resolve({ block: r.block ?? null, problem: r.error?.msg ?? null });
  });
  expect(plan.problems).toEqual([]);
  return plan.text;
}
const draftsOf = (text: string, lang: ScriptLang, live: Uint8Array | null = null) => {
  const c = checkAsm({ 'main.asm': text }, 'main.asm', lang), parts: AsmGfxPart[] = [];
  expect(c.problems).toEqual([]);
  const gfx = (p: AsmGfxPart): LibraryDraft => { parts.push(p); const data = c.asm.mem.slice(p.start, p.end); return { kind: p.kind, bytes: data, data, name: 'x', from: { file: 'demo.prg' } }; };
  return { parts, drafts: asmScriptDrafts(c, asmScriptBlocks([{ path: 'main.asm', text }]).blocks[0], { text, lang, project: 'demo', live, gfx }) };
};

describe.each(['kickass', '64tass'] as const)('a script block for the library (%s)', lang => {
  it('is each of its outputs that the library keeps, under its label', async () => {
    const { drafts, parts } = draftsOf(await made(lang), lang);
    // (no screen, text or number, and not the table outside the block)
    expect(drafts.map(d => [d.kind, d.name])).toEqual([['sprites', 'my_ship'], ['chars', 'my_font'], ['colours', 'my_bars'], ['tables', 'my_wave'], ['tables', 'my_rows'], ['tables', 'my_sine']]);
    expect(parts.map(p => [p.kind, p.end - p.start, p.mc])).toEqual([['sprites', 128, true], ['chars', 8, null]]);
    expect(drafts[0].from).toMatchObject({ project: 'demo', file: 'main.asm', start: parts[0].start, end: parts[0].end });
    expect([...drafts[1].data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(drafts[2]).toMatchObject({ row: 4, data: Uint8Array.of(6, 14, 3, 1, 1, 3, 14, 6) });
    // (low and high bytes: one table of words)
    expect(drafts[3]).toMatchObject({ as: 'lohi', data: Uint8Array.of(2, 1, 4, 3, 6, 5) });
    expect(drafts[3].from.end! - drafts[3].from.start!).toBe(6);
    expect(drafts[4]).toMatchObject({ as: 'words', data: Uint8Array.of(0, 4, 0x28, 4) });
    expect([...drafts[5].data]).toEqual([20, 30, 40]);
  });

  it('has the debugged machine\'s bytes of its tables too', async () => {
    const text = await made(lang), { drafts } = draftsOf(text, lang, new Uint8Array(0x10000).fill(9));
    expect(drafts[3].table!.live).toEqual(new Uint8Array(6).fill(9));
    expect(drafts[5].table).toMatchObject({ show: 'file', live: Uint8Array.of(9, 9, 9) });
  });
});
