/* A block put in at an address chosen in the memory map (spec 10.7, Insert at…): asm-insert-at.ts. The rest of the program
 * stays where it is, whatever line the block goes above. */
import { describe, expect, it } from 'vitest';
import { asmBlockText, asmGfxWrap, asmInsertAt, asmInsertOpen, asmProgramReads, blockWorld, checkAsm, scriptBlockRun, type AsmInsertAtJob, type ScriptLang, type Vfs } from '../src/index';

const KICK = ['BasicUpstart2(start)', '* = $0810 "Program"', 'start:  lda #$80', '        sta $07f8', '        inc $d020', '        jmp start', 'table:  .byte 1, 2, 3', 'last:', '* = $3000', 'more:   .byte 9', ''].join('\n');
const TASS = ['* = $0801', '        .word next', '        .word 10', '        .null $9e, "2064"', 'next    .word 0', '* = $0810', 'start   lda #$80', '        sta $07f8', '        inc $d020', '        jmp start', 'table   .byte 1, 2, 3', 'last', '* = $3000', 'more    .byte 9', ''].join('\n');
const lineOf = (text: string, part: string) => text.split('\n').findIndex(l => l.includes(part)) + 1;
const sprites = (lang: ScriptLang, to: number, n = 2) => { const r = asmBlockText({ kind: 'sprite', lang, name: 'ship', bytes: new Uint8Array(64 * n).fill(0xff), at: to, mc: false }); if (!('text' in r)) throw new Error('no text'); return r.text; };
const job = (src: string, lang: ScriptLang, above: string, to: number, more: Partial<AsmInsertAtJob> = {}): AsmInsertAtJob => {
  const vfs: Vfs = { 'main.asm': src };
  return { vfs, main: 'main.asm', lang, check: checkAsm(vfs, 'main.asm', lang, {}), file: 'main.asm', at: lineOf(src, above), text: sprites(lang, to), kind: 'sprite', to, size: 128, ...more };
};
const put = (o: AsmInsertAtJob, text: string): string => { const l = (o.vfs[o.file] as string).split('\n'); l.splice(o.at - 1, 0, ...text.replace(/\n$/, '').split('\n')); return l.join('\n'); };

describe('a block at an address (Insert at…)', () => {
  for (const [lang, src] of [['kickass', KICK], ['64tass', TASS]] as const) {
    it(`${lang}: in the middle of code, what comes after it stays where it was, and is the same program`, () => {
      const o = job(src, lang, 'inc $d020', 0x2000), r = asmInsertAt(o);
      expect([r.problem, r.kept, r.unchecked, r.shown]).toEqual([null, 0x0815, null, true]);
      expect(r.text.trimEnd().split('\n').pop()).toContain('* = $0815');
      const c = checkAsm({ 'main.asm': put(o, r.text) }, 'main.asm', lang, {});
      expect(c.problems).toEqual([]);
      expect(c.names.get('ship')).toBe(0x2000);
      for (const [n, v] of o.check.names) expect([n, c.names.get(n)]).toEqual([n, v]);
      for (let a = 0; a < 0x10000; a++) if (o.check.asm.written[a]) expect(c.asm.mem[a]).toBe(o.check.asm.mem[a]);
    });
    it(`${lang}: where an address comes after it, or nothing does, it needs no * = after it; a label alone there does`, () => {
      expect(asmInsertAt(job(src, lang, '* = $3000', 0x2000))).toMatchObject({ problem: null, kept: null });
      const end = job(src, lang, 'start', 0x2000);
      expect(asmInsertAt({ ...end, at: src.split('\n').length })).toMatchObject({ problem: null, kept: null });
      expect(asmInsertAt(job(src, lang, src.split('\n').find(l => /^last/.test(l))!, 0x2000))).toMatchObject({ problem: null, kept: 0x081e });
    });
    it(`${lang}: a program with nothing in it yet, and one that does not assemble`, () => {
      const empty = job('', lang, '', 0x4000, { at: 1 });
      expect(asmProgramReads(empty.check)).toBeNull();
      expect(asmInsertAt(empty)).toMatchObject({ problem: null, kept: null, unchecked: null });
      const bad = asmInsertAt(job(src.replace('jmp start', 'jmp nowhere'), lang, 'inc $d020', 0x2000));
      expect(bad.problem).toBeNull();
      expect(bad.unchecked).toMatch(/main\.asm line \d+/);
      expect(bad.text).toBe(sprites(lang, 0x2000));
    });
  }
  it('is not put over the program, in a macro, or in a part that is not assembled', () => {
    expect(asmInsertAt(job(KICK, 'kickass', 'inc $d020', 0x3000)).problem).toMatch(/\$3000/);
    const macro = `${KICK}.macro twice() {\n        nop\n        inc $d021\n}\n`;
    expect(asmInsertAt(job(macro, 'kickass', 'inc $d021', 0x2000)).problem).toMatch(/not part of what main\.asm makes/);
    const off = `${KICK}.if (false) {\n        inc $d021\n}\n`;
    expect(asmInsertAt(job(off, 'kickass', 'inc $d021', 0x2000)).problem).toMatch(/not part of what/);
  });
  it('the last lines of a source another one imports: what the other goes on with stays too', () => {
    const vfs: Vfs = { 'main.asm': '* = $0810\nstart:  nop\n#import "part.asm"\nafter:  rts\n', 'part.asm': 'part:   inx\n' };
    const o: AsmInsertAtJob = { vfs, main: 'main.asm', lang: 'kickass', check: checkAsm(vfs, 'main.asm', 'kickass', {}), file: 'part.asm', at: 2, text: sprites('kickass', 0x2000), kind: 'sprite', to: 0x2000, size: 128 };
    expect(o.check.problems).toEqual([]);
    expect(asmInsertAt(o)).toMatchObject({ problem: null, kept: 0x0812 });
  });
  it('says whether the program shows it there', () => {
    expect(asmInsertAt(job(KICK, 'kickass', 'inc $d020', 0x2000)).shown).toBe(true);
    expect(asmInsertAt(job(KICK, 'kickass', 'inc $d020', 0x2100)).shown).toBe(false);
    expect(asmInsertAt(job(KICK, 'kickass', 'inc $d020', 0x6000)).shown).toBe(false);
  });
});

describe('a block a script makes, at an address', () => {
  const TURN = { name: 'turn', code: 'js' as const, source: '// @in source: sprite\n// @out sprites: sprite[]\nblock.output("sprites", [block.input.source, block.input.source]);\n' };
  it('the graphics the script moves are kept after it, so that what it makes is at the address', async () => {
    const o = job(KICK, 'kickass', 'inc $d020', 0x4000, { text: sprites('kickass', 0x4000, 1), size: 64 }), r = asmInsertAt(o);
    const text = put(o, r.text), files = [{ path: 'main.asm', text }], world = (t: string) => blockWorld(checkAsm({ 'main.asm': t }, 'main.asm', 'kickass', {}), [{ path: 'main.asm', text: t }], 'kickass');
    const w = asmGfxWrap(text, 'main.asm', lineOf(text, '@block sprite'), TURN, world(files[0].text), {}, true);
    if ('problem' in w) throw new Error(w.problem);
    expect([w.base, w.kept, w.after?.at]).toEqual([[], 'ship_base', lineOf(text, '// @end') + 1]);
    const c = checkAsm({ 'main.asm': w.text }, 'main.asm', 'kickass', {});
    expect(c.problems).toEqual([]);
    expect([c.names.get('ship'), c.names.get('ship_base'), c.names.get('table')]).toEqual([0x4000, 0x4040, o.check.names.get('table')]);
  });
  it('is run in the source opened for it, and is where it was put', async () => {
    const MAKE = { name: 'make', code: 'js' as const, source: '// @out sprites: sprite[]\n// @out count: byte\n' };
    const o = job(KICK, 'kickass', 'inc $d020', 0x4000), tail = '        * = $0815', open = asmInsertOpen(o, '        * = $4000', tail);
    const sources = { vfs: { 'main.asm': open.text }, main: 'main.asm' };
    const j = { world: blockWorld(o.check, [{ path: 'main.asm', text: KICK }], 'kickass'), file: 'main.asm', text: open.text, block: null, at: open.at, script: MAKE, ins: {}, outs: { sprites: 'ball', count: 'ball_count' } };
    const { plan } = await scriptBlockRun(j, sources, () => ({ block: { outputs: { sprites: [new Uint8Array(63).fill(1), new Uint8Array(63).fill(2)], count: 2 } } as never }));
    expect(plan.problems).toEqual([]);
    const r = asmInsertAt({ ...o, text: `        * = $4000\n${plan.text}`, size: plan.bytes + plan.code });
    expect([r.problem, r.kept]).toEqual([null, 0x0815]);
    expect(checkAsm({ 'main.asm': put(o, r.text) }, 'main.asm', 'kickass', {}).names.get('ball')).toBe(0x4000);
  });
});
