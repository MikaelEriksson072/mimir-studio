/* A picture's screen and colours with its bitmap or charset (spec 10.7, Skärmen och färgerna med): asm-gfx-picture.ts. */
import { describe, expect, it } from 'vitest';
import { asmBlockMarks, asmBlockText, asmGfxBlock, asmInsertAt, asmPictureApart, asmPictureCode, asmPictureIn, asmPictureMove, asmPictureOf, asmPictureScreen, asmMemoryParts, asmVicCode, asmVicSetup, checkAsm, type AsmGfxBlock, type ScriptLang, type Vfs } from '../src/index';

const koala = Uint8Array.from({ length: 10001 }, (_, i) => (i === 10000 ? 10 : (i * 7 + (i >> 8) * 13) & 0xff));
const pic = (lang: ScriptLang, at: number, mc = true) => { const r = asmBlockText({ kind: 'bitmap', lang, name: 'nice', bytes: koala, picture: true, mc, at }); if (!('text' in r)) throw new Error('no text'); return r.text; };
const program = (lang: ScriptLang, at = 0x6000, set: string[] = [], after = '', mc = true) => [
  ...(lang === 'kickass' ? ['BasicUpstart2(start)', '* = $0810 "Program"', 'start:'] : ['* = $0810', 'start']), ...set.map(l => `        ${l}`), '        jmp start', pic(lang, at, mc).trimEnd(), ...(after ? [after] : []), ''].join('\n');
function open(text: string, lang: ScriptLang) {
  const vfs: Vfs = { 'main.asm': text }, check = checkAsm(vfs, 'main.asm', lang);
  expect(check.problems).toEqual([]);
  const g = asmGfxBlock(vfs, check, lang, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks.find(m => m.kind === 'bitmap')!.line) as AsmGfxBlock;
  const p = asmPictureOf(vfs, check, lang, g), parts = asmMemoryParts(check, [{ path: 'main.asm', text }], null, { file: 'main.asm', from: g.b.from, to: g.b.to });
  const move = (to: number, screenTo: number | null, calls = true) => asmPictureMove({ vfs, main: 'main.asm', lang, check, b: g.b, span: g.span, script: g.script, to, calls }, p, screenTo);
  return { vfs, check, g, p, parts, move };
}
const bytes = (c: ReturnType<typeof checkAsm>, at: number, n: number) => [...c.asm.mem.slice(at, at + n)];
const BANK1 = ['lda $dd00', 'and #%11111100', 'ora #%00000010', 'sta $dd00', 'lda #$08', 'sta $d018'];

for (const lang of ['kickass', '64tass'] as const) describe(`the parts of a picture, ${lang}`, () => {
  it('are found by their names, and the screen has a place to go', () => {
    const o = open(program(lang), lang);
    expect(o.p).toEqual({ screen: { name: 'nice_screen', at: 0x7f40 }, colors: { name: 'nice_colors', at: 0x8328 }, bgs: [{ reg: 0xd021, name: 'nice_bg', byte: false }] });
    expect(asmPictureScreen(o.p, 8000, 0x6000, o.parts)).toEqual({ there: false, to: 0x4000 });
    expect(asmPictureIn(pic(lang, 0x6000), 'nice', 'bitmap', 0x6000, 8000)).toEqual(o.p);
    expect(asmPictureIn(pic(lang, 0x6000, false), 'nice', 'bitmap', 0x6000, 8000)).toMatchObject({ screen: { name: 'nice_screen' }, colors: null, bgs: [] });
  });
  it('the screen alone is moved: the bitmap, the colours and what follows stay', () => {
    const o = open(program(lang, 0x6000, BANK1, lang === 'kickass' ? 'last:   .byte 5' : 'last    .byte 5'), lang), m = o.move(0x6000, 0x4000);
    expect(m).toMatchObject({ problem: null, screen: { name: 'nice_screen', to: 0x4000 }, keeps: [0x8328], shown: true, hand: [], left: [] });
    const c = checkAsm({ ...o.vfs, ...m.texts }, 'main.asm', lang);
    expect(c.problems).toEqual([]);
    expect(['nice', 'nice_screen', 'nice_colors', 'last'].map(n => c.names.get(n))).toEqual([0x6000, 0x4000, 0x8328, o.check.names.get('last')]);
    expect(bytes(c, 0x4000, 1000)).toEqual([...koala.slice(8000, 9000)]);
    expect(bytes(c, 0x6000, 8000)).toEqual([...koala.slice(0, 8000)]);
    // and once it is there, nothing more is asked
    const again = open(m.texts['main.asm'], lang);
    expect(asmPictureScreen(again.p, 8000, 0x6000, again.parts)).toEqual({ there: true, to: 0x4000 });
  });
  it('both are moved to another bank, and the lines to change are those of the source as it was', () => {
    const o = open(program(lang, 0x2000, ['lda #$18', 'sta $d018']), lang), to = asmPictureScreen(o.p, 8000, 0xa000, o.parts)!.to!, m = o.move(0xa000, to);
    expect(to >> 14).toBe(2);
    expect(m).toMatchObject({ problem: null, screen: { to }, left: [] });
    const c = checkAsm({ ...o.vfs, ...m.texts }, 'main.asm', lang), lines = o.vfs['main.asm']!.toString().split('\n');
    expect(c.problems).toEqual([]);
    expect(['nice', 'nice_screen', 'nice_colors'].map(n => c.names.get(n))).toEqual([0xa000, to, 0x4328]);
    for (const h of m.hand) expect(lines[h.line - 1].trim()).toBe(h.text);
    // (the * = that would have kept the screen where it was is not left behind)
    expect(m.keeps).toEqual([0x4328]);
    expect(m.texts['main.asm']).not.toContain('* = $3f40');
  });
  it('the screen left where it is: a move as before', () => {
    const o = open(program(lang), lang);
    expect(o.move(0x4000, null)).toMatchObject({ problem: null, screen: null, keeps: [0x7f40] });
    expect(o.move(0x6000, null).problem).toBe('It is there already');
  });
  it('the lines copy the colours, and the screen when it is left, and assemble', () => {
    const o = open(program(lang), lang), own = asmPictureCode(o.p!, null, lang), all = asmPictureCode(o.p!, 0x4000, lang);
    expect(own.problem).toBeNull();
    expect(own.code).not.toContain('nice_screen');
    for (const [code, screen] of [[own.code, false], [all.code, true]] as const) {
      const s = asmVicSetup('bitmap', 8000, 0x6000, [{ kind: 'screen', start: 0x4000, end: 0x43e8, name: 'nice_screen' }], true);
      const text = program(lang).replace('        jmp start', `${asmVicCode(s, s.with[0], lang)}${code}        jmp start`), c = checkAsm({ 'main.asm': text }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      // run: a 6502 in small, for the instructions these lines have
      const mem = Uint8Array.from(c.asm.mem), end = c.names.get('start')!; let pc = end, a = 0, x = 0, z = false;
      const w = () => mem[pc + 1] | (mem[pc + 2] << 8);
      for (let n = 0; n < 100000; n++) {
        const op = mem[pc];
        if (op === 0x4c) break;
        else if (op === 0xa9) { a = mem[pc + 1]; pc += 2; } else if (op === 0xa2) { x = mem[pc + 1]; pc += 2; }
        else if (op === 0xad) { a = mem[w()]; pc += 3; } else if (op === 0xbd) { a = mem[w() + x]; pc += 3; }
        else if (op === 0x8d) { mem[w()] = a; pc += 3; } else if (op === 0x9d) { mem[w() + x] = a; pc += 3; }
        else if (op === 0x29) { a &= mem[pc + 1]; pc += 2; } else if (op === 0x09) { a |= mem[pc + 1]; pc += 2; }
        else if (op === 0xe8) { x = (x + 1) & 255; z = !x; pc++; } else if (op === 0xd0) { const d = mem[pc + 1]; pc += 2; if (!z) pc += d < 128 ? d : d - 256; }
        else throw new Error(`op ${op.toString(16)}`);
      }
      expect([...mem.slice(0xd800, 0xdbe8)]).toEqual([...koala.slice(9000, 10000)]);
      expect([mem[0xd021], mem[0xd018], mem[0xdd00] & 3, mem[0xdbe8]]).toEqual([10, 0x08, 2, 0]);
      expect([...mem.slice(0x4000, 0x43e8)]).toEqual(screen ? [...koala.slice(8000, 9000)] : Array(1000).fill(0));
    }
  });
  it('is put in with its screen apart, and the rest of the program stays', () => {
    const src = program(lang).split('\n').filter((_, i) => i < 4).join('\n').replace(/BasicUpstart2\(start\)\n/, '') + '\n', vfs: Vfs = { 'main.asm': src }, check = checkAsm(vfs, 'main.asm', lang);
    for (const mc of [true, false]) {
      const text = asmPictureApart(pic(lang, 0x6000, mc), 'nice', 0x4000, 0x7f40, lang);
      const r = asmInsertAt({ vfs, main: 'main.asm', lang, check, file: 'main.asm', at: 2, text, kind: 'bitmap', to: 0x6000, size: mc ? 10000 : 9000 });
      expect(r.problem).toBeNull();
      const l = src.split('\n'); l.splice(1, 0, ...r.text.split('\n').slice(0, -1));
      const c = checkAsm({ 'main.asm': l.join('\n') }, 'main.asm', lang);
      expect(c.problems).toEqual([]);
      expect(['nice', 'nice_screen', 'nice_colors', 'start'].map(n => c.names.get(n))).toEqual([0x6000, 0x4000, mc ? 0x7f40 : undefined, check.names.get('start')]);
      expect(bytes(c, 0x4000, 1000)).toEqual([...koala.slice(8000, 9000)]);
    }
  });
});
describe('what is copied from under a ROM', () => {
  const at = (n: number) => asmPictureCode({ screen: null, colors: { name: 'c', at: n }, bgs: [] }, null, 'kickass');
  it('has the ROM out meanwhile, and says when it cannot be read', () => {
    expect(at(0xa000).code).toContain('lda #$36');
    expect(at(0xe000).code).toMatch(/php[\s\S]*sei[\s\S]*lda #\$35[\s\S]*lda #\$37[\s\S]*plp/);
    expect(at(0xcf00)).toMatchObject({ code: '', problem: expect.stringContaining('under the I/O') });
    expect(at(0x5000).code).not.toContain('$01');
  });
});
