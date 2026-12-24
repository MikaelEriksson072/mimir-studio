/* Graphics made by a script (spec 10.7, Grafik ur ett skript): the types sprite, char, bitmap and screen a script's
 * input or output can be (its bytes, or its rows of pixels), an output of them written as a block of their kind, and a
 * block of graphics of the source given a script in the Inspector: made a script block whose lines are what the script
 * makes, as many as it makes, taken out of it again, and the scripts to start from. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPython } from './helpers/python';
import {
  ANIM_JS, ANIM_PY, BITMAP_ANIM_JS, BITMAP_ANIM_PY, CHAR_ANIM_JS, CHAR_ANIM_PY, SCREEN_ANIM_JS, SCREEN_ANIM_PY, asmApplyLineEdits, blockRunKey, asmGfxSwitch, asmGfxWrap, asmScriptBlocks, asmScriptBlockUnwrap, blockBytes, blockRead, blockTypeText, blockValue, blockValueText, blockWorld, checkAsm, gfxOutputs, gfxScriptFits, gfxScriptGives, gfxScriptStarter, gfxSourceInput, gfxSourceValue, scriptBlockPrepare,
  parseBlockType, runJs, runPy, scriptBlockEdited, scriptBlockHeadEdits, scriptBlockJob, scriptBlockRoom, scriptBlockRun, scriptBlockSpec, scriptBlockStates, type BlockScript, type ScriptEnv, type ScriptLang, type Vfs,
} from '../src';

const lines = (...l: string[]) => l.join('\n');
const env: ScriptEnv = { files: [], names: new Map() };
const why = (type: string, v: unknown) => { try { blockValue(parseBlockType(type), v, 'o'); return 'ok'; } catch (e) { return (e as Error).message; } };
const val = (type: string, v: unknown) => blockValue(parseBlockType(type), v, 'o') as number[];

describe('graphics as a script block\'s type', () => {
  it('reads sprite, char, bitmap and screen, alone and in a series, multicolour or hires', () => {
    for (const s of ['sprite', 'sprite[]', 'sprite[8]', 'sprite[frames] multicolor', 'char[256] hires', 'char', 'bitmap', 'bitmap multicolor', 'screen', 'screen[2]']) expect(blockTypeText(parseBlockType(s))).toBe(s);
    expect(blockTypeText(parseBlockType('sprite mc [4]'))).toBe('sprite[4] multicolor');
    expect(blockTypeText(parseBlockType('char multicolour'))).toBe('char multicolor');
    expect(parseBlockType('sprite[] hires')).toEqual({ kind: 'list', of: { kind: 'gfx', of: 'sprite', mc: false } });
    const no = (s: string) => { try { parseBlockType(s); return 'ok'; } catch (e) { return (e as Error).message; } };
    expect(no('screen multicolor')).toMatch(/a screen is a byte a cell, not pixels/);
    expect(no('byte multicolor')).toMatch(/this is no sprite, char or bitmap/);
    expect(no('sprite multicolor hires')).toMatch(/how the sprite is drawn is said twice/);
    expect(no('{ s: sprite }')).toMatch(/a sprite is a whole input or output, or a series of them/);
    expect(no('sprite[][]')).toMatch(/not a part of a record or of a series of series/);
    expect(no('sprite dec')).toMatch(/says how a number is written: this is a sprite/);
  });

  it('takes a sprite as its bytes: 64, or 63 and the 64th left out', () => {
    const b = Array.from({ length: 64 }, (_, i) => i);
    expect(val('sprite', b)).toEqual(b);
    expect(val('sprite', b.slice(0, 63))).toEqual([...b.slice(0, 63), 0]);
    expect(val('sprite', Uint8Array.from(b))).toEqual(b);
    expect(why('sprite', b.slice(0, 10))).toMatch(/^o: 10 bytes, and a sprite is 64 \(or 63: the 64th is not drawn\)/);
    expect(why('char', [1, 2, 300, 4, 5, 6, 7, 8])).toBe('o[2]: 300 is not a byte (0 to 255)');
    expect(why('sprite', 5)).toMatch(/o: 5 is no sprite: its 64 bytes, or its 21 rows of 24 pixels/);
  });

  it('takes rows of pixels: texts, lists of numbers, one text a row a line; as wide as the graphics hires, half as wide multicolour', () => {
    // a char: an arrow
    const arrow = ['...##...', '..####..', '.######.', '########', '...##...', '...##...', '...##...', '........'];
    expect(val('char', arrow)).toEqual([0x18, 0x3c, 0x7e, 0xff, 0x18, 0x18, 0x18, 0x00]);
    expect(val('char', `\n${arrow.join('\n')}\n`)).toEqual(val('char', arrow));
    expect(val('char', arrow.map(r => [...r].map(c => (c === '#' ? 1 : 0))))).toEqual(val('char', arrow));
    // any character other than . space 0 - _ is a pixel set
    expect(val('char', arrow.map(r => r.replace(/#/g, 'X').replace(/\./g, ' ')))).toEqual(val('char', arrow));
    // multicolour: four pixels a byte, two bits each, the leftmost in the top bits
    expect(val('char multicolor', ['0123', '3210', '....', '1111', '2222', '3333', '0000', '1.2.'])).toEqual([0x1b, 0xe4, 0, 0x55, 0xaa, 0xff, 0, 0x48]);
    expect(val('char', Array.from({ length: 8 }, () => [0, 1, 2, 3]))).toEqual(new Array(8).fill(0x1b));
    // a sprite: three bytes a row, the 64th 0
    const s = val('sprite', Array.from({ length: 21 }, (_, y) => (y === 0 ? `#${'.'.repeat(22)}#` : '.'.repeat(24))));
    expect(s.slice(0, 3)).toEqual([0x80, 0x00, 0x01]);
    expect(s.length).toBe(64);
    expect(s.slice(3).every(b => b === 0)).toBe(true);
    expect(val('sprite multicolor', Array.from({ length: 21 }, () => '123.........')).slice(0, 3)).toEqual([0x6c, 0, 0]);
    // what is wrong is said
    expect(why('char', arrow.slice(0, 7))).toMatch(/^o: 7 rows, and a char has 8/);
    expect(why('char', ['.......', ...arrow.slice(1)])).toMatch(/^o\[0\]: a row of 7 pixels: a char's rows are 8 pixels, or 4 multicolour ones/);
    expect(why('char', [...arrow.slice(0, 7), '....'])).toMatch(/^o\[7\]: a row of 4 pixels, and the first row has 8/);
    expect(why('char multicolor', arrow)).toMatch(/rows of 8 pixels, and a multicolour char's rows are 4 pixels/);
    expect(why('char hires', Array.from({ length: 8 }, () => '0123'))).toMatch(/multicolour ones, 4 wide, are for a multicolour char/);
    expect(why('char', ['..##.2..', ...arrow.slice(1)])).toMatch(/"2" at pixel 5 is no hires pixel/);
    expect(why('char', Array.from({ length: 8 }, () => '01x3'))).toMatch(/"x" at pixel 2 is no multicolour pixel/);
    expect(why('char', Array.from({ length: 8 }, () => [0, 0, 0, 4]))).toBe('o[0][3]: 4 is no multicolour pixel (0 to 3)');
  });

  it('puts a bitmap\'s rows in its cells as the VIC reads them, and takes a screen a row of 40 bytes at a time', () => {
    const rows = Array.from({ length: 200 }, (_, y) => Array.from({ length: 320 }, (_, x) => (x === 9 && y === 10 ? '#' : '.')).join(''));
    const b = val('bitmap', rows);
    // (row 10 is in the second row of cells, its third line; x 9 in the second cell, its second pixel from the left)
    expect(b.length).toBe(8000);
    expect(b.findIndex(v => v !== 0)).toBe(320 + 8 + 2);
    expect(b[330]).toBe(0x40);
    const scr = val('screen', Array.from({ length: 25 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x + y) & 255)));
    expect(scr.slice(0, 3)).toEqual([0, 1, 2]);
    expect(scr[40]).toBe(1);
    expect(why('screen', Array.from({ length: 25 }, () => 'HELLO'))).toMatch(/a row of a screen is a list of 40 bytes/);
    expect(why('screen', new Array(1000).fill(32))).toBe('ok');
  });

  it('takes a series of them as all their bytes one after the other, so many at a time', () => {
    const t = parseBlockType('sprite[]');
    const all = Array.from({ length: 128 }, (_, i) => i & 255);
    expect(blockValue(t, all, 'o')).toEqual([all.slice(0, 64), all.slice(64)]);
    expect(why('char[]', new Array(20).fill(0))).toBe('o: 20 bytes, which are not a whole number of chars (8 bytes each)');
    expect(why('char[2]', new Array(24).fill(0))).toBe('o: 3 values, and its type says 2');
  });

  it('gives their bytes, reads them back from a table, and says them in a few words', () => {
    const t = parseBlockType('char[]'), v = [[1, 2, 3, 4, 5, 6, 7, 8], [9, 9, 9, 9, 9, 9, 9, 9]];
    const b = blockBytes(t, v);
    expect([...b]).toEqual(v.flat());
    expect(blockRead(t, a => b[a], 0, b.length).value).toEqual(v);
    expect(blockRead(parseBlockType('sprite'), a => a & 255, 0, null).value).toEqual(Array.from({ length: 64 }, (_, i) => i));
    expect(() => blockRead(parseBlockType('sprite'), () => 0, 0, 40)).toThrow(/a sprite at \$0000 goes past the end of the table/);
    expect(blockValueText(t, v)).toBe('2 chars (16 bytes)');
    expect(blockValueText(parseBlockType('sprite[] multicolor'), [new Array(64).fill(0)])).toBe('1 multicolour sprite (64 bytes)');
    expect(blockValueText(parseBlockType('bitmap'), new Array(8000).fill(0))).toBe('a bitmap (8000 bytes)');
  });
});

/* ---- a block of graphics given a script ---- */

/** a script that makes `frames` sprites, each a bar as wide as its number, and how many as a constant */
const BARS: BlockScript = { name: 'bars', code: 'js', source: lines(
  '// @about Sprites with a bar as wide as their number',
  '// @in  frames: byte = 3        // how many sprites',
  '// @out sprites: sprite[frames] // the frames',
  '// @out count: number           // how many',
  'const n = block.inputs.frames, out = [];',
  'for (let f = 0; f < n; f++) out.push(Array.from({ length: 21 }, (_, y) => y === 0 ? "#".repeat(f + 1).padEnd(24, ".") : ".".repeat(24)));',
  'block.output("sprites", out);',
  'block.output("count", n);',
) };

const SRC = (tass = false) => {
  const cm = tass ? ';' : '//', l = (n: string) => (tass ? n : `${n}:`);
  return lines(
    tass ? '* = $1000' : '* = $1000 "code"',
    `${l('start')}  lda #ship / 64`,
    '        sta $07f8',
    tass ? '        ldx #ship_count' : '        ldx #ship_count',
    '        rts',
    '        .align $40',
    `${cm} @block sprite`,
    l('ship'),
    `        ${cm} sprite 0: 24×21`,
    ...Array.from({ length: 21 }, () => '        .byte %11111111, %00000000, %11111111'),
    `        .byte $00                               ${cm} the 64th byte: not drawn`,
    `${cm} @end`,
    `${l('after')}  .byte $aa`,
    '',
  );
};

/** the block on the mark at `mark` given a script and run, as the Inspector does it: the source it makes (null: the
 *  run wrote nothing, `problems` say why) and the wrap */
async function attach(src: string, s: BlockScript, mark: number, lang: ScriptLang = 'kickass', change?: (ins: Record<string, string>) => Record<string, string>, given?: Record<string, string>) {
  const files = [{ path: 'main.asm', text: src }], world0 = blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', lang), files, lang);
  const w = asmGfxWrap(src, 'main.asm', mark, s, world0, given);
  if ('problem' in w) return { problem: w.problem };
  const vfs: Vfs = { 'main.asm': w.text }, check = checkAsm(vfs, 'main.asm', lang), world = blockWorld(check, [{ path: 'main.asm', text: w.text }], lang);
  let job = scriptBlockJob(world, w.block, s);
  if (change) job = { ...job, ins: change({ ...job.ins }) };
  let prints: string[] = [];
  const { plan } = await scriptBlockRun(job, { vfs, main: 'main.asm' }, (inputs, prep) => {
    // (the room as the Assembler gives it)
    const r = (s.code === 'py' ? runPy : runJs)(env, { source: s.source, pads: [] }, { block: { inputs, room: prep.room?.bytes ?? null } });
    prints = r.prints ?? [];
    return { block: r.block ?? null, problem: r.error ? r.error.msg : null };
  });
  // (the text the editor gets: the block's lines in place of the lines the wrap took)
  const out = src.split('\n');
  out.splice(w.from - 1, w.to - w.from + 1, ...w.base, ...plan.text.replace(/\n$/, '').split('\n'));
  return { wrap: w, plan, text: plan.ok ? out.join('\n') : null, problems: plan.problems, prints };
}

describe('a block of graphics given a script', () => {
  it('lists the scripts that make graphics of the block\'s kind', () => {
    expect(gfxOutputs(scriptBlockSpec(BARS.source, 'js'), 'sprite').map(p => p.name)).toEqual(['sprites']);
    expect(gfxScriptFits(BARS, 'sprite')).toBe(true);
    expect(gfxScriptFits(BARS, 'char')).toBe(false);
    expect(gfxScriptFits({ source: '// @out c: char\n', code: 'js' }, 'char')).toBe(true);
    expect(gfxScriptFits({ source: '// @out t: byte[]\n', code: 'js' }, 'sprite')).toBe(false);
  });

  it('becomes a script block: its lines are what the script makes, as many sprites as it makes, under the block\'s label', async () => {
    const src = SRC(), r = await attach(src, BARS, 7);
    expect(r.problems).toEqual([]);
    // the block's lines with the .align above its mark, the label after it
    expect([r.wrap!.from, r.wrap!.to, r.wrap!.label, r.wrap!.outs]).toEqual([6, 32, 'ship', { sprites: 'ship', count: 'ship_count' }]);
    const out = r.text!.split('\n');
    expect(out.slice(5, 9)).toEqual(['// @script bars', '// @out sprites = ship', '// @out count   = ship_count', expect.stringMatching(/^\/\/ @generated [0-9a-f]{8} [0-9a-f]{8} /)]);
    expect(out.slice(9, 15)).toEqual(['        .align $40', '// @block sprite', 'ship:', '        // sprites: sprite[frames] · the frames', '        // sprite 0 of 3: 24×21', '        .byte %10000000, %00000000, %00000000']);
    expect(r.text).toMatch(/^\.const ship_count = \$03 +\/\/ count: number · how many$/m);
    expect(r.plan!.outputs.map(o => `${o.label}: ${o.what}`)).toEqual(['ship: 3 sprites, 192 bytes', 'ship_count: the constant ship_count = $03']);
    expect(r.plan!.verified).toMatch(/the sources assemble/);
    // the program: the sprites where the label is, the code that uses the names, the line after the block
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    const at = c.names.get('ship')!;
    expect(at % 64).toBe(0);
    expect([c.asm.mem[at], c.asm.mem[at + 64], c.asm.mem[at + 128]]).toEqual([0x80, 0xc0, 0xe0]);
    expect(c.names.get('ship_count')).toBe(3);
    expect(c.names.get('after')).toBe(at + 192);
    // the block stands as its script makes it, and run again it is the same
    const files = [{ path: 'main.asm', text: r.text! }], world = blockWorld(c, files, 'kickass');
    const b = asmScriptBlocks(files).blocks[0];
    expect(scriptBlockStates(world, [b], () => BARS)[0].state).toBe('ok');
    expect(scriptBlockEdited(r.text!, b)).toBe(false);
  });

  it('grows and shrinks with what the script makes: an input given more frames, then fewer', async () => {
    const more = await attach(SRC(), BARS, 7, 'kickass', ins => ({ ...ins, frames: '8' }));
    expect(more.problems).toEqual([]);
    expect(more.text).toContain('// @in  frames  = 8');
    expect(more.text).toContain('// sprite 7 of 8: 24×21');
    const c = checkAsm({ 'main.asm': more.text! }, 'main.asm', 'kickass');
    expect(c.names.get('after')! - c.names.get('ship')!).toBe(8 * 64);
    // the block as it is now, run with 1 frame: its lines go with the sprites
    const files = [{ path: 'main.asm', text: more.text! }], world = blockWorld(c, files, 'kickass'), b = asmScriptBlocks(files).blocks[0];
    const { plan } = await scriptBlockRun({ ...scriptBlockJob(world, b, BARS), ins: { frames: '1' } }, { vfs: { 'main.asm': more.text! }, main: 'main.asm' }, inputs => {
      const r = runJs(env, { source: BARS.source, pads: [] }, { block: { inputs } });
      return { block: r.block ?? null };
    });
    expect(plan.problems).toEqual([]);
    expect(plan.text.split('\n').length).toBeLessThan(more.text!.split('\n').length / 4);
    const c1 = checkAsm({ 'main.asm': plan.newText }, 'main.asm', 'kickass');
    expect(c1.names.get('after')! - c1.names.get('ship')!).toBe(64);
    expect(c1.names.get('ship_count')).toBe(1);
  });

  it('does the same in 64tass', async () => {
    const r = await attach(SRC(true), BARS, 7, '64tass');
    expect(r.problems).toEqual([]);
    expect(r.text!.split('\n').slice(5, 8)).toEqual(['; @script bars', '; @out sprites = ship', '; @out count   = ship_count']);
    expect(r.text).toMatch(/^ship_count = \$03 +; count: number · how many$/m);
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', '64tass');
    expect(c.ok).toBe(true);
    expect(c.asm.mem[c.names.get('ship')! + 64]).toBe(0xc0);
  });

  it('takes the label above its mark, and makes one when it has none', async () => {
    const src = SRC().replace('        .align $40\n// @block sprite\nship:', '        .align $40\nship:\n// @block sprite');
    const r = await attach(src, BARS, 8);
    expect(r.problems).toEqual([]);
    expect([r.wrap!.from, r.wrap!.label]).toEqual([6, 'ship']);
    const bare = await attach(SRC().replace('ship:\n', '').replace(/ship/g, 'sprites'), BARS, 7);
    expect(bare.problems).toEqual([]);
    // (the code names sprites, which nothing defines now: the block's label is that name)
    expect(bare.wrap!.label).toBe('sprites');
    expect(checkAsm({ 'main.asm': bare.text! }, 'main.asm', 'kickass').ok).toBe(true);
    // a label with code after it in the block: ship: .fill 64, $55 (64tass: ship .fill 64, $55 from the first column)
    const filled = SRC().replace(/ship:\n[\s\S]*?\n\/\/ @end/, 'ship:   .fill 64, $55\n// @end');
    const f = await attach(filled, BARS, 7);
    expect([f.problems, f.wrap!.label]).toEqual([[], 'ship']);
    expect(checkAsm({ 'main.asm': f.text! }, 'main.asm', 'kickass').ok).toBe(true);
    const tass = await attach(SRC(true).replace(/\nship\n[\s\S]*?\n; @end/, '\nship    .fill 64, $55\n; @end'), BARS, 7, '64tass');
    expect([tass.problems, tass.wrap!.label]).toEqual([[], 'ship']);
  });

  it('says why a block cannot have a script', () => {
    const src = SRC(), files = [{ path: 'main.asm', text: src }], world = blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'), files, 'kickass');
    const no = (text: string, mark: number, s: BlockScript = BARS) => { const w = asmGfxWrap(text, 'main.asm', mark, s, world); return 'problem' in w ? w.problem : 'ok'; };
    expect(no(src, 3)).toMatch(/line 3 is no mark of sprites, a charset, a bitmap or a screen/);
    expect(no(src.replace('// @end\n', ''), 7)).toMatch(/has no \/\/ @end: put one after its last line/);
    expect(no(src, 7, { name: 'chars', code: 'js', source: '// @out c: char[]\n' })).toMatch(/the script "chars" makes no sprites: it declares no output of sprite or sprite\[\]/);
    const r = asmGfxWrap(src, 'main.asm', 7, BARS, world);
    expect(no((r as { text: string }).text, 10)).toMatch(/is in the script block of bars \(line 6\) already/);
  });

  it('writes nothing when the script makes what is no sprite, and the block\'s own lines are not the script\'s until it has run', async () => {
    const bad: BlockScript = { ...BARS, name: 'bad', source: BARS.source.replace('"#".repeat(f + 1).padEnd(24, ".")', '"#".repeat(f + 1)') };
    const r = await attach(SRC(), bad, 7);
    expect(r.text).toBeNull();
    expect(r.problems!.join()).toMatch(/a row of 1 pixel: a sprite's rows are 24 pixels/);
    // the wrap alone: the block's lines are the hand's
    const b = r.wrap!.block;
    expect([b.made, b.loose]).toEqual([null, true]);
    expect(scriptBlockEdited(r.wrap!.text, b)).toBe(true);
  });

  it('makes the block of the scripting guide\'s example: a ball that grows, a frame a sprite (docs/scripting.md, Graphics from a script)', async () => {
    const guide = readFileSync(join(__dirname, '../../../docs/scripting.md'), 'utf8').replace(/\r\n/g, '\n');
    const part = guide.slice(guide.indexOf('id="g-script-block-gfx"'));
    const source = /```js\n([\s\S]*?)```/.exec(part)![1];
    const r = await attach(SRC(), { name: 'ball', code: 'js', source }, 7, 'kickass', ins => ({ ...ins, frames: '3' }));
    expect(r.problems).toEqual([]);
    expect(r.text).toContain('        // sprite 2 of 3: 24×21\n');
    expect(r.text).toMatch(/^\.const ship_count = \$03 /m);
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), at = c.names.get('ship')!;
    // (row 10 of the first frame: a ball of radius 2 round x 11.5, pixels 10-13; of the last, radius 2 + 2·8/3, 5-18)
    expect([...c.asm.mem.slice(at + 30, at + 33)]).toEqual([0b00000000, 0b00111100, 0b00000000]);
    expect([...c.asm.mem.slice(at + 128 + 30, at + 128 + 33)]).toEqual([0b00000111, 0b11111111, 0b11100000]);
  });

  it('is taken out of its script block again: the graphics it made stay, the block\'s own lines go', async () => {
    const r = await attach(SRC(), BARS, 7);
    const b = asmScriptBlocks([{ path: 'main.asm', text: r.text! }]).blocks[0];
    const out = asmApplyLineEdits(r.text!, asmScriptBlockUnwrap(b));
    expect(out).not.toMatch(/@script|@out|@generated|@endscript/);
    expect(out).toContain('// @block sprite\nship:\n        // sprites: sprite[frames] · the frames\n        // sprite 0 of 3: 24×21');
    const c = checkAsm({ 'main.asm': out }, 'main.asm', 'kickass');
    expect(c.ok).toBe(true);
    expect(c.asm.mem[c.names.get('ship')! + 128]).toBe(0xe0);
  });

  it('has its head written anew with other inputs, its lines left as they are', async () => {
    const r = await attach(SRC(), BARS, 7);
    const files = [{ path: 'main.asm', text: r.text! }], world = blockWorld(checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), files, 'kickass');
    const b = asmScriptBlocks(files).blocks[0];
    const out = asmApplyLineEdits(r.text!, scriptBlockHeadEdits(b, { world, script: BARS, ins: { frames: "5" }, outs: Object.fromEntries(b.outs.map(o => [o.name, o.label])) }));
    expect(out.split('\n').slice(5, 9)).toEqual(['// @script bars', '// @in  frames  = 5', '// @out sprites = ship', '// @out count   = ship_count']);
    expect(out.split('\n').length).toBe(r.text!.split('\n').length + 1);
    const b2 = asmScriptBlocks([{ path: 'main.asm', text: out }]).blocks[0];
    expect(scriptBlockStates(blockWorld(checkAsm({ 'main.asm': out }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: out }], 'kickass'), [b2], () => BARS)[0].state).toBe('stale');
  });

  it('keeps the sprite drawn in the block for a script that moves one: a block of its own before it, ship_base, given as its source', async () => {
    const rotate: BlockScript = { name: 'anim_rotate', code: 'js', source: ANIM_JS.find(t => t.name === 'anim_rotate')!.source };
    const r = await attach(SRC(), rotate, 7, 'kickass', ins => ({ ...ins, frames: '4' }));
    expect(r.problems).toEqual([]);
    expect([r.wrap!.kept, r.wrap!.ins]).toEqual(['ship_base', { source: 'ship_base' }]);
    const t = r.text!.split('\n');
    // (the block as it was, its label ship_base, an empty line, then the script block with the label ship)
    expect(t.slice(5, 9)).toEqual(['        .align $40', '// @block sprite', 'ship_base:', '        // sprite 0: 24×21']);
    expect(t[31]).toBe('// @end');
    expect(t.slice(32, 35)).toEqual(['', '// @script anim_rotate', '// @in  source  = ship_base']);
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), ship = c.names.get('ship')!, base = c.names.get('ship_base')!;
    expect(c.ok).toBe(true);
    // (the first frame is the sprite as it was drawn, the next turned a quarter round)
    expect([...c.asm.mem.slice(ship, ship + 63)]).toEqual([...c.asm.mem.slice(base, base + 63)]);
    expect([...c.asm.mem.slice(ship + 64, ship + 127)]).not.toEqual([...c.asm.mem.slice(base, base + 63)]);
    expect(r.text).toMatch(/^\.const ship_count = \$04 /m);
    // 64tass: the label without its colon
    const tass = await attach(SRC(true), { ...rotate }, 7, '64tass');
    expect(tass.problems).toEqual([]);
    expect(tass.text!.split('\n').slice(6, 8)).toEqual(['; @block sprite', 'ship_base']);
    expect(checkAsm({ 'main.asm': tass.text! }, 'main.asm', '64tass').ok).toBe(true);
    // a multicolour block: multicolor is given too
    const mc = await attach(SRC().replace('// @block sprite', '// @block sprite multicolor'), rotate, 7);
    expect(mc.wrap!.ins).toEqual({ source: 'ship_base', multicolor: 'true' });
    // nothing drawn in it (all 0): nothing kept, the script's own ship
    const empty = await attach(SRC().replace(/%11111111, %00000000, %11111111/g, '%00000000, %00000000, %00000000'), rotate, 7);
    expect([empty.wrap!.kept, empty.wrap!.base, empty.problems]).toEqual([null, [], []]);
    // another label among its lines is left out of the copy (alone on its line, or spaces before code): no name is
    // defined twice, and ship_base's table is the whole sprite
    const mid = await attach(SRC().replace('        .byte $00  ', 'ship_mid:\n        .byte $00  ').replace('        .byte %11111111, %00000000, %11111111\n', 'ship_row: .byte %11111111, %00000000, %11111111\n'), rotate, 7, 'kickass', ins => ({ ...ins, frames: '2' }));
    expect([mid.problems, mid.problem]).toEqual([[], undefined]);
    expect(mid.wrap!.base.filter(l => /ship_(mid|row)/.test(l))).toEqual([]);
    expect(mid.wrap!.base).toContain('          .byte %11111111, %00000000, %11111111');
    const cm = checkAsm({ 'main.asm': mid.text! }, 'main.asm', 'kickass');
    expect(cm.ok).toBe(true);
    expect([...cm.asm.mem.slice(cm.names.get('ship')!, cm.names.get('ship')! + 63)]).toEqual([...cm.asm.mem.slice(cm.names.get('ship_base')!, cm.names.get('ship_base')! + 63)]);
    // a script that draws its own: nothing kept either
    const star = await attach(SRC(), { name: 'anim_star', code: 'js', source: ANIM_JS[0].source }, 7);
    expect([star.wrap!.kept, star.problems]).toEqual([null, []]);
  });

  it('writes the inputs given with the script in its head (Insert block\'s fields): those it declares, not empty; the sprite kept for one that moves it stays its source', async () => {
    const r = await attach(SRC(), BARS, 7, 'kickass', undefined, { frames: ' 5 ', nothing: '3', count: '' });
    expect(r.problems).toEqual([]);
    expect(r.wrap!.ins).toEqual({ frames: '5' });
    expect(r.text).toContain('// @script bars\n// @in  frames  = 5\n// @out sprites = ship\n');
    expect(r.text).toContain('// sprite 4 of 5: 24×21');
    expect(r.text).toMatch(/^\.const ship_count = \$05 /m);
    // turned round: its own inputs given, the sprite drawn in the block its source whatever is given for it
    const rotate: BlockScript = { name: 'anim_rotate', code: 'js', source: ANIM_JS.find(t => t.name === 'anim_rotate')!.source };
    const t = await attach(SRC(), rotate, 7, 'kickass', undefined, { frames: '3', turn: '180', source: 'after' });
    expect(t.problems).toEqual([]);
    expect(t.wrap!.ins).toEqual({ frames: '3', turn: '180', source: 'ship_base' });
    expect(t.text).toContain('// @script anim_rotate\n// @in  source  = ship_base\n// @in  frames  = 3\n// @in  turn    = 180\n');
    expect(t.text).toMatch(/^\.const ship_count = \$03 /m);
  });

  it('gives the frames a script makes before its block is in the source (Insert block\'s preview): its graphics, count, colours and tile; one that moves graphics given them as bytes', () => {
    const src = SRC(), files = [{ path: 'main.asm', text: src }], world = blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'), files, 'kickass');
    // (as the dialog runs it: the inputs read with no block yet, then the script run with them)
    const preview = (s: BlockScript, gfx: 'sprite' | 'char' | 'bitmap' | 'screen', ins: Record<string, string>, source?: Uint8Array) => {
      const spec = scriptBlockSpec(s.source, s.code), prep = scriptBlockPrepare({ world, file: 'main.asm', text: src, block: null, at: 3, script: s, ins, outs: { [gfxOutputs(spec, gfx)[0].name]: 'mimir_preview' } });
      expect(prep.problems).toEqual([]);
      const inputs = { ...prep.inputs }, from = gfxSourceInput(spec, gfx);
      if (source && from) inputs[from.name] = gfxSourceValue(from, gfx, source);
      const r = runJs(env, { source: s.source, pads: [] }, { block: { inputs, room: null } });
      expect(r.error).toBeUndefined();
      return gfxScriptGives(spec, gfx, r.block!.outputs, inputs);
    };
    const tpl = (list: readonly { name: string; source: string }[], name: string): BlockScript => ({ name, code: 'js', source: list.find(t => t.name === name)!.source });
    // the star: 6 sprites, hires, no colours
    const star = preview(tpl(ANIM_JS, 'anim_star'), 'sprite', { frames: '6' });
    expect([star.bytes.length, star.count, star.mc, star.colorram, star.cycle, star.tile]).toEqual([6 * 64, 6, false, null, null, null]);
    // turned round: the sprite given is its first frame, the next turned; 63 bytes will do for it
    const arrow = Uint8Array.from({ length: 63 }, (_, i) => (i % 3 === 1 ? 0x18 : 0));
    const turned = preview(tpl(ANIM_JS, 'anim_rotate'), 'sprite', { frames: '4' }, arrow);
    expect([turned.bytes.length, turned.count]).toEqual([4 * 64, 4]);
    expect([...turned.bytes.slice(0, 63)]).toEqual([...arrow]);
    expect([...turned.bytes.slice(64, 127)]).not.toEqual([...arrow]);
    // a charset: its tile is its cols and rows, a colour for each char of a frame's tile
    const water = preview(tpl(CHAR_ANIM_JS, 'chars_water'), 'char', { frames: '4', cols: '2', rows: '1' });
    expect([water.bytes.length, water.count, water.tile, water.colorram?.length]).toEqual([4 * 2 * 8, 4, { cols: 2, rows: 1 }, 4 * 2]);
    // screens with a colour RAM each; a bitmap, multicolour as its output says, with its colour cycle
    const plasma = preview(tpl(SCREEN_ANIM_JS, 'screen_plasma'), 'screen', { frames: '2' });
    expect([plasma.bytes.length, plasma.count, plasma.colorram?.length]).toEqual([2000, 2, 2000]);
    const tunnel = preview(tpl(BITMAP_ANIM_JS, 'bitmap_tunnel'), 'bitmap', {});
    expect([tunnel.bytes.length, tunnel.mc, tunnel.cycle?.length]).toEqual([8000, true, 12]);
    // a value its type does not take is said as when the block is written
    expect(() => gfxScriptGives(scriptBlockSpec(BARS.source, 'js'), 'sprite', { sprites: [[1, 2, 3]], count: 1 }, { frames: 1 })).toThrow(/^sprites\[0\]: 3 bytes, and a sprite is 64/);
    expect(() => gfxScriptGives(scriptBlockSpec(BARS.source, 'js'), 'sprite', {}, {})).toThrow('the script gave no output sprites');
    // a sprite given alone (not a series): the first of the bytes
    expect(gfxSourceValue({ name: 's', type: parseBlockType('sprite'), typeText: 'sprite', comment: '', line: 1 }, 'sprite', Uint8Array.from({ length: 128 }, (_, i) => i))).toEqual(Array.from({ length: 64 }, (_, i) => i));
  });

  it('keys a run by its script, inputs and room: the preview\'s run is the block\'s once it is in (Insert uses it), unless the script reads the program', () => {
    // (as the dialog runs it: no block yet; then as the block's run does with it in the source)
    const src = SRC(), world = blockWorld(checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'), [{ path: 'main.asm', text: src }], 'kickass');
    const both = (s: BlockScript, given: Record<string, string>, source?: Uint8Array) => {
      const spec = scriptBlockSpec(s.source, s.code), made = gfxOutputs(spec, 'sprite')[0];
      const pv = scriptBlockPrepare({ world, file: 'main.asm', text: src, block: null, at: 3, script: s, ins: given, outs: { [made.name]: 'mimir_preview' } });
      const inputs = { ...pv.inputs }, from = gfxSourceInput(spec, 'sprite');
      if (source && from) inputs[from.name] = gfxSourceValue(from, 'sprite', source);
      const w = asmGfxWrap(src, 'main.asm', 7, s, world, given);
      if ('problem' in w) throw new Error(w.problem);
      const files = [{ path: 'main.asm', text: w.text }], job = scriptBlockJob(blockWorld(checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass'), files, 'kickass'), w.block, s);
      const prep = scriptBlockPrepare(job);
      expect(prep.problems).toEqual([]);
      return [blockRunKey(s, inputs, null), blockRunKey(s, prep.inputs, null)];
    };
    const tpl = (name: string): BlockScript => ({ name, code: 'js', source: ANIM_JS.find(t => t.name === name)!.source });
    // the star with frames given: one key
    const [a, b] = both(tpl('anim_star'), { frames: '2*3', points: '7' });
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    // turned round: the ship drawn in the block given as bytes, and read from ship_base once it is in: one key
    const ship = (() => { const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass'), at = c.names.get('ship')!; return c.asm.mem.slice(at, at + 64); })();
    const [c, d] = both(tpl('anim_rotate'), { frames: '4' }, ship);
    expect(c).not.toBeNull();
    expect(c).toBe(d);
    // other inputs, another room or another script: another key
    expect(blockRunKey(tpl('anim_star'), { frames: 6 }, null)).not.toBe(blockRunKey(tpl('anim_star'), { frames: 7 }, null));
    expect(blockRunKey(tpl('anim_star'), { frames: 6 }, 100)).not.toBe(blockRunKey(tpl('anim_star'), { frames: 6 }, null));
    expect(blockRunKey(tpl('anim_star'), { a: 1, b: [1, 2] }, null)).toBe(blockRunKey(tpl('anim_star'), { b: Uint8Array.from([1, 2]), a: 1 }, null));
    // a script that reads the program (its memory, a label's address, the library …): none; named in a comment it does not
    const one = (source: string, code: 'js' | 'py' = 'js') => blockRunKey({ source, code }, {}, null);
    expect(one('// @out s: sprite\nblock.output("s", mem.slice(0x2000, 0x2040));')).toBeNull();
    expect(one('// @out s: sprite\nconst at = addr("ship");')).toBeNull();
    expect(one('# @out s: sprite\nx = library.find("arrow")', 'py')).toBeNull();
    expect(one('// the sprites from mem, as files have them\n/* blocks */\nblock.output("s", []);')).not.toBeNull();
    expect(one('# mem and files\nblock.output("s", [])  # library', 'py')).not.toBeNull();
    expect(one('const x = block.inputs; print(x.mem, x.files);')).not.toBeNull();
    // every animation to start from is keyed: its run is used again
    for (const t of [...ANIM_JS, ...ANIM_PY, ...CHAR_ANIM_JS, ...CHAR_ANIM_PY, ...BITMAP_ANIM_JS, ...BITMAP_ANIM_PY, ...SCREEN_ANIM_JS, ...SCREEN_ANIM_PY]) expect([t.name, t.code, blockRunKey(t, {}, null) != null]).toEqual([t.name, t.code, true]);
  });

  it('given another script keeps the inputs both have and gives a script that moves a sprite the one kept', async () => {
    const rotate: BlockScript = { name: 'anim_rotate', code: 'js', source: ANIM_JS.find(t => t.name === 'anim_rotate')!.source };
    const star: BlockScript = { name: 'anim_star', code: 'js', source: ANIM_JS.find(t => t.name === 'anim_star')!.source };
    const r = await attach(SRC().replace('// @block sprite', '// @block sprite multicolor'), rotate, 7, 'kickass', ins => ({ ...ins, frames: '6', turn: '90' }));
    const files = [{ path: 'main.asm', text: r.text! }], world = blockWorld(checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), files, 'kickass');
    const b = asmScriptBlocks(files).blocks[0];
    // to the star: frames (a byte in both), not turn (the star has none) or source
    const toStar = asmGfxSwitch(b, world, star, 'sprite', rotate);
    expect('ins' in toStar && toStar.ins).toEqual({ frames: '6' });
    expect('label' in toStar && toStar.label).toBe('ship');
    // back to turning: the sprite kept as ship_base is its source again, multicolour as its mark says
    const back = asmGfxSwitch({ ...b, script: 'anim_star', ins: [{ ...b.ins.find(i => i.name === 'frames')! }] }, world, rotate, 'sprite', star);
    expect('ins' in back && back.ins).toEqual({ frames: '6', source: 'ship_base', multicolor: 'true' });
  });

  it('a charset block given chars scrolled keeps the char drawn in it as font_base; a bitmap block given a tunnel gets the picture and its colour cycle', async () => {
    const scroll: BlockScript = { name: 'chars_scroll', code: 'js', source: CHAR_ANIM_JS.find(t => t.name === 'chars_scroll')!.source };
    const ARROW = [0x18, 0x3c, 0x7e, 0xff, 0x18, 0x18, 0x18, 0x18];
    const font = lines('* = $1000 "code"', 'start:  lda #$1e', '        sta $d018', '        rts', '* = $3000 "chars"', '// @block charset', `font:   .byte ${ARROW.map(v => '$' + v.toString(16).padStart(2, '0')).join(', ')}`, '// @end', '');
    const r = await attach(font, scroll, 6);
    expect(r.problems).toEqual([]);
    expect([r.wrap!.kept, r.wrap!.ins]).toEqual(['font_base', { source: 'font_base' }]);
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), at = c.names.get('font')!, base = c.names.get('font_base')!;
    expect(c.ok).toBe(true);
    expect([...c.asm.mem.slice(base, base + 8)]).toEqual(ARROW);
    // 8 frames of the char, each a pixel further right, round: the first as drawn, the next its bytes turned right
    const ror = (v: number) => (v >> 1) | ((v & 1) << 7);
    expect([...c.asm.mem.slice(at, at + 8)]).toEqual(ARROW);
    expect([...c.asm.mem.slice(at + 8, at + 16)]).toEqual(ARROW.map(ror));
    expect(r.text).toMatch(/^\.const font_count = \$08 /m);
    expect(r.text).toMatch(/^\.const font_tile  *= \$01 /m);
    // no colours given: none
    expect(r.text).toMatch(/^font_colorram:\n *\/\/ colorram: byte\[\] cols a line .*\n *\/\/ nothing\n/m);
    // the source's colours given: they move with the chars, a frame's on a line
    const tinted = await attach(font, scroll, 6, 'kickass', ins => ({ ...ins, colorram: '[13]' }));
    expect(tinted.problems).toEqual([]);
    const ct = checkAsm({ 'main.asm': tinted.text! }, 'main.asm', 'kickass'), cat = ct.names.get('font_colorram')!;
    expect([...ct.asm.mem.slice(cat, cat + 8)]).toEqual(new Array(8).fill(13));
    // waves of 2 × 1 chars: two colours a line, a line a frame
    const water: BlockScript = { name: 'chars_water', code: 'js', source: CHAR_ANIM_JS.find(t => t.name === 'chars_water')!.source };
    const w = await attach(font, water, 6);
    expect(w.problems).toEqual([]);
    const rows = w.text!.slice(w.text!.indexOf('font_colorram:')).split('\n').slice(1).filter(l => /^\s+\.byte /.test(l));
    expect(rows.map(l => l.split(',').length)).toEqual(new Array(8).fill(2));
    expect(checkAsm({ 'main.asm': w.text! }, 'main.asm', 'kickass').ok).toBe(true);
    // a multicolour charset: multicolor is given too
    expect((await attach(font.replace('// @block charset', '// @block charset multicolor'), scroll, 6)).wrap!.ins).toEqual({ source: 'font_base', multicolor: 'true' });

    // a bitmap block: the tunnel's picture under its label, multicolour, and its cycle after it; nothing kept
    const tunnel: BlockScript = { name: 'bitmap_tunnel', code: 'js', source: BITMAP_ANIM_JS.find(t => t.name === 'bitmap_tunnel')!.source };
    const pic = lines('* = $1000 "code"', 'start:  rts', '* = $2000 "pic"', '// @block bitmap', 'pic:    .fill 8000, $55', '// @end', '');
    const b = await attach(pic, tunnel, 4);
    expect(b.problems).toEqual([]);
    expect([b.wrap!.kept, b.wrap!.base]).toEqual([null, []]);
    expect(b.text).toContain('// @block bitmap multicolor\npic:\n');
    const cb = checkAsm({ 'main.asm': b.text! }, 'main.asm', 'kickass');
    expect(cb.ok).toBe(true);
    expect([cb.names.get('pic'), cb.names.get('pic_cycle')]).toEqual([0x2000, 0x2000 + 8000]);
    expect([...cb.asm.mem.slice(0x2000 + 8000, 0x2000 + 8012)]).toEqual([0, 0x6e, 3, 3, 0x06, 14, 14, 0x30, 6, 6, 0xe3, 0]);
  });

  it('a screen block with no room for a colour RAM each where it is gets one for all; one too big for its place says how big and how much room', async () => {
    const life: BlockScript = { name: 'screen_life', code: 'js', source: SCREEN_ANIM_JS.find(t => t.name === 'screen_life')!.source };
    // the code at $c000 and the screen block after it: its screens start at the next 1 KB, $c400, and from there to
    // $ffff there is room for 15360 bytes; 8 screens with a colour RAM each are 16000
    const src = lines('BasicUpstart2(start)', '* = $c000', 'start:  sei', '        jmp start', '// @block screen', 'screen: .byte $08, $09', '        .fill 998, $20', '// @end', '');
    const r = await attach(src, life, 5);
    expect(r.problems).toEqual([]);
    expect(r.prints![0]).toContain('8 screens of Life and their colours (with a colour RAM each they are 16000 bytes, and where the block is there is room for 15360: one colour RAM for all the frames)');
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), ram = c.names.get('screen_colorram')!;
    expect([c.ok, c.names.get('screen'), ram - c.names.get('screen')!]).toEqual([true, 0xc400, 8000]);
    expect([c.asm.written[ram + 999], c.asm.written[ram + 1000]]).toEqual([1, 0]);
    // 16 frames do not fit even so: what the block is and how much room it has
    const big = await attach(src, life, 5, 'kickass', ins => ({ ...ins, frames: '16' }));
    expect(big.problems).toEqual([expect.stringMatching(/^with the block in them the sources do not assemble \(main\.asm line \d+: .*past \$ffff.*\): the block is 17000 bytes, and where it is, from \$c400, there is room for 15360: nothing is written$/)]);
  });

  it('says where a block is and how many bytes it can be there: up to bytes that stay put, less what moves with it', () => {
    const script: BlockScript = { name: 't', code: 'js', source: '// @out t: byte[]\nblock.output("t", [block.room & 255]);' };
    const room = (text: string, lang: ScriptLang = 'kickass') => {
      const files = [{ path: 'main.asm', text }], world = blockWorld(checkAsm({ 'main.asm': text }, 'main.asm', lang), files, lang);
      return scriptBlockRoom(scriptBlockJob(world, asmScriptBlocks(files).blocks[0], script), { vfs: { 'main.asm': text }, main: 'main.asm' });
    };
    // (the 100 bytes after the block move with it; the part at $4000 stays)
    const kick = (body: string[]) => lines('* = $1000', 'start:  rts', '// @script t', '// @out t = tab', ...body, '// @endscript', 'after:  .fill 100, 0', '* = $4000 "other"', '        .byte 1', '');
    expect(room(kick([]))).toEqual({ at: 0x1001, bytes: 0x4000 - 0x1001 - 100 });
    // what the block's lines write now is its own: the same room
    expect(room(kick(['tab:    .fill 50, 0']))).toEqual({ at: 0x1001, bytes: 0x4000 - 0x1001 - 100 });
    // nothing above it: to $ffff
    expect(room(lines('* = $c000', 'start:  rts', '// @script t', '// @out t = tab', '// @endscript', ''))).toEqual({ at: 0xc001, bytes: 0x10000 - 0xc001 });
    expect(room(lines('* = $1000', 'start   rts', '; @script t', '; @out t = tab', '; @endscript', 'after   .fill 100, 0', '* = $4000', '        .byte 1', ''), '64tass')).toEqual({ at: 0x1001, bytes: 0x4000 - 0x1001 - 100 });
    // in a macro that is not called: not known
    expect(room(lines('* = $1000', 'start:  rts', '.macro M() {', '// @script t', '// @out t = tab', '// @endscript', '}', ''))).toBe(null);
  });

  it('a screen block given a screen scrolled keeps the screen drawn in it as scr_base, a cleared one is not kept; fire gives a colour RAM for each screen after them, 40 colours a line', async () => {
    const scroll: BlockScript = { name: 'screen_scroll', code: 'js', source: SCREEN_ANIM_JS.find(t => t.name === 'screen_scroll')!.source };
    const drawn = lines('* = $1000 "code"', 'start:  rts', '* = $4000 "screen"', '// @block screen', 'scr:    .byte $08, $09', '        .fill 998, $20', '// @end', '');
    const r = await attach(drawn, scroll, 4);
    expect(r.problems).toEqual([]);
    expect([r.wrap!.kept, r.wrap!.ins]).toEqual(['scr_base', { source: 'scr_base' }]);
    const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass'), at = c.names.get('scr')!;
    expect(c.ok).toBe(true);
    // 8 screens, 5 cells further right each: the second has HI at cells 5 and 6
    expect([...c.asm.mem.slice(at, at + 3)]).toEqual([8, 9, 0x20]);
    expect([...c.asm.mem.slice(at + 1000 + 4, at + 1000 + 8)]).toEqual([0x20, 8, 9, 0x20]);
    expect(c.names.get('scr_count')).toBe(8);
    expect(r.text).toMatch(/^\.const scr_count = \$08 /m);
    // a cleared screen (all spaces) is not kept: the script moves its own box
    const cleared = await attach(lines('* = $1000 "code"', 'start:  rts', '* = $4000 "screen"', '// @block screen', 'scr:    .fill 1000, $20', '// @end', ''), scroll, 4);
    expect([cleared.wrap!.kept, cleared.wrap!.base]).toEqual([null, []]);
    // fire: its 8 screens, and its colour RAM after them under scr_colorram
    const fire: BlockScript = { name: 'screen_fire', code: 'js', source: SCREEN_ANIM_JS.find(t => t.name === 'screen_fire')!.source };
    const b = await attach(drawn, fire, 4);
    expect(b.problems).toEqual([]);
    expect(b.wrap!.kept).toBe(null);
    const cb = checkAsm({ 'main.asm': b.text! }, 'main.asm', 'kickass');
    expect(cb.ok).toBe(true);
    expect([cb.names.get('scr'), cb.names.get('scr_colorram')]).toEqual([0x4000, 0x4000 + 8000]);
    expect([cb.asm.mem[0x4000 + 8000], cb.asm.mem[0x4000 + 8999]]).toEqual([9, 7]);
    // 8 colour RAMs, 40 colours a line: 200 lines
    const ram = b.text!.slice(b.text!.indexOf('\nscr_colorram:\n'));
    const rows = ram.slice(0, ram.indexOf('// @end')).split('\n').filter(l => /^\s+\.byte /.test(l));
    expect([rows.length, rows.every(l => l.split(',').length === 40)]).toEqual([200, true]);
    expect(cb.names.get('scr_count')).toBe(8);
    expect(cb.asm.written[0x4000 + 16000 - 1] && !cb.asm.written[0x4000 + 16000]).toBe(true);
  });
});

describe('the scripts to start from', () => {
  beforeAll(async () => { await loadPython(); });
  const MARKS = { sprite: 'sprite', char: 'charset', bitmap: 'bitmap', screen: 'screen' } as const;
  for (const code of ['js', 'py'] as const) for (const gfx of ['sprite', 'char', 'bitmap', 'screen'] as const) {
    it(`${code}: ${gfx}: declares an output of ${gfx}s, and makes them in a block of the source`, async () => {
      const t = gfxScriptStarter(gfx, code), s: BlockScript = { name: t.name, source: t.source, code };
      expect(scriptBlockSpec(t.source, code).problems).toEqual([]);
      expect(gfxScriptFits(s, gfx)).toBe(true);
      const src = lines('* = $1000', 'start:  rts', `// @block ${MARKS[gfx]}`, 'pic:', '        .byte 0', '// @end', 'after:  .byte $aa', '');
      const r = await attach(src, s, 3);
      expect(r.problems).toEqual([]);
      const c = checkAsm({ 'main.asm': r.text! }, 'main.asm', 'kickass');
      expect(c.ok).toBe(true);
      const n = { sprite: 8 * 64, char: 9 * 8, bitmap: 8000, screen: 1000 }[gfx];
      expect(c.names.get('after')! - c.names.get('pic')!).toBe(n);
      const mem = c.asm.mem.subarray(c.names.get('pic')!, c.names.get('pic')! + n);
      expect(mem.some(b => b !== 0)).toBe(true);
      if (gfx === 'char') expect([...mem.subarray(64, 72)]).toEqual(new Array(8).fill(0xff));
    });
  }
});
