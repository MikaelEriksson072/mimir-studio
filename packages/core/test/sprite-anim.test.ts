/* An animation of sprites for a program's own code (spec 10.8 and 10.12): the file Paint exports (paint/sprite-anim.ts) and the
 * macro that plays it (the template "Sprite animation macro", asm-sprite-anim.ts), in the whole C64 and held pixel for pixel against
 * what Paint shows; the same bytes in Kick Assembler and 64tass; what it says when it cannot be made. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { asmLint } from '../src/asm-lint';
import { checkAsm } from '../src/asm-project';
import { asmTemplateText } from '../src/asm-templates';
import { newPaint, NONE, paintBytes, paintSaves, playOrder, readSpriteAnim, spriteAnimOf, withCel, type PaintDoc } from '../src/paint';
import { animFile, anims, empty, infoOf, program, withClips } from './helpers/sprite-anim';
import { chance, differing, dots, frames, over, roms, runs, screens, seen } from './helpers/paint-show';

const LANGS = ['kickass', '64tass'] as const;
const built = (vfs: ReturnType<typeof program>, lang: typeof LANGS[number] = 'kickass') => {
  const c = checkAsm(vfs, 'main.asm', lang);
  expect(c.problems.map(p => `${p.file}:${p.line} ${p.msg}`)).toEqual([]);
  return c;
};
const on = (vfs: ReturnType<typeof program>): { m: AsmC64; sym: (n: string) => number } => { const c = built(vfs); return { m: new AsmC64(c, { roms: roms! }), sym: n => Number(c.asm.symbols.get(`anim.${n}`)) }; };
const problem = (d: PaintDoc): string => { const a = spriteAnimOf(d); return 'problem' in a ? a.problem : ''; };
const all = anims();

describe('the file', () => {
  it('has each picture once, the clips that come in the frames where those are, and says what it is', () => {
    const d = withClips(all['two by two, multicolour, with other pictures and colours in each frame'], [{ name: 'Walk', from: 1, to: 2, way: 'loop' }, { name: 'Jump', from: 0, to: 2, way: 'once' }, { name: 'Back', from: 1, to: 3, way: 'back' }, { name: 'Sway', from: 0, to: 2, way: 'pingpong' }]), i = infoOf(animFile(d));
    expect(i).toMatchObject({ sprites: 4, frames: 4, graphics: 16, x: 124, y: 110 });
    expect(i.clips).toEqual([
      { name: 'All the frames', first: 0, last: 3, once: false }, { name: 'Walk', first: 1, last: 2, once: false }, { name: 'Jump', first: 0, last: 2, once: true },
      { name: 'Back', first: 4, last: 6, once: false }, { name: 'Sway', first: 7, last: 10, once: false },
    ]);
    expect(i.ticks).toEqual([12, 6, 9, 9, 12]);
  });
  it('counts a picture that comes again once, and a frame that is shown for long as several steps', () => {
    const r = chance(5), one = over(empty(), r, { x: 0, y: 0 }), a = one.frames[0].cels.l2.px, b = dots(one, 'l2', r), d = { ...frames(one, 4, 5, (x, f) => withCel(x, f, 'l2', { px: f & 1 ? b : a })) };
    expect(infoOf(animFile(d)).graphics).toBe(2);
    const slow = { ...d, frames: d.frames.map((f, k) => (k === 1 ? { ...f, ticks: 500 } : k === 2 ? { ...f, ticks: 251 } : f)) }, i = infoOf(animFile(slow));
    expect(i.clips[0]).toMatchObject({ first: 0, last: 5 });
    expect(i.ticks[0]).toBe(5 + 500 + 251 + 5);
  });
  it('is of one layer when that is asked for, and has no sprite that is always empty', () => {
    const d = all['two layers, the one in front hires, twice as high'];
    expect(infoOf(animFile(d)).sprites).toBe(3);
    expect(infoOf(animFile(d, 'l3'))).toMatchObject({ sprites: 1, x: 88, y: 94 });
    expect(infoOf(animFile(d, 'l2'))).toMatchObject({ sprites: 2, x: 84, y: 90 });
    const m = newPaint({ mode: 'sprites', cols: 3, rows: 2 }), px = new Uint8Array(36 * 42).fill(NONE); px[36 * 21 + 13] = 7;
    expect(infoOf(animFile(withCel(m, 0, 'l1', { px })))).toMatchObject({ sprites: 1, graphics: 1, x: 24, y: 50 });
  });
  it('is among what Paint exports: of all the layers of sprites, and of each when there are several', () => {
    const d = all['two layers, the one in front hires, twice as high'], of = (x: PaintDoc) => paintSaves(x).filter(s => s.ext === 'msan'), names = d.layers.filter(l => l.sprites).reverse();
    expect(of(d).map(s => s.id)).toEqual(['anim', ...names.map(l => `anim:${l.id}`)]);
    expect(of(d).map(s => s.label)).toEqual(['Sprite animation', ...names.map(l => `Sprite animation of ${l.name}`)]);
    expect(paintBytes(d, 0, 'anim')).toEqual(animFile(d));
    expect(paintBytes(d, 1, 'anim:l2')).toEqual(animFile(d, 'l2'));
    expect(of(newPaint({ mode: 'sprites', cols: 2, rows: 1 })).map(s => s.id)).toEqual(['anim']);
    expect(of(empty())).toEqual([]);
    expect(() => paintBytes(newPaint({ mode: 'sprites', cols: 2, rows: 1 }), 0, 'anim')).toThrow('There is no sprite animation in it: there is nothing drawn in its sprites');
  });
  it('says why there is none', () => {
    const r = chance(9);
    expect(problem(empty())).toBe('it has no sprites that are seen');
    expect(problem(newPaint({ mode: 'sprites', cols: 2, rows: 1 }))).toBe('there is nothing drawn in its sprites');
    expect(problem(over(empty(), r, { cols: 3, rows: 3 }))).toMatch(/^it has 9 sprites, and a C64 has eight/);
    expect(problem(frames(over(empty(), r, {}), 257, 1, x => x))).toBe('it has 257 frames: a sprite animation has 256 at most');
    const two = over(over(empty(), r, { mc: true }), r, { x: 60, mc: true }), d = { ...two, layers: two.layers.map(l => (l.id === 'l3' ? { ...l, sprites: { ...l.sprites!, pairs: [2, 3] } } : l)) };
    expect(problem(d)).toMatch(/^its multicolour sprites do not all share the same two colours/);
    expect(problem(withClips(frames(over(empty(), r, {}), 200, 1, x => x), [{ name: 'back', from: 0, to: 199, way: 'back' }]))).toMatch(/^its frames and clips are 400 steps/);
    expect(readSpriteAnim(new Uint8Array(100))).toBeNull();
    const b = animFile(all['eight sprites']);
    expect(readSpriteAnim(b)).not.toBeNull();
    expect(readSpriteAnim(b.subarray(0, b.length - 1))).toBeNull();
  });
});

describe('the macro', () => {
  it('is the same bytes in Kick Assembler and 64tass, with no likely mistake', () => {
    for (const [name, d] of Object.entries(all)) for (const o of [{}, { at: 0x2000, sprite: 8 - infoOf(animFile(d)).sprites }]) {
      const [a, b] = LANGS.map(lang => {
        const vfs = program(lang, animFile(d), o), c = built(vfs, lang), files = Object.entries(vfs).flatMap(([path, text]) => (typeof text === 'string' ? [{ path, text }] : []));
        expect(asmLint(c, files, lang).filter(l => l.level === 'warning'), `${name} ${lang}`).toEqual([]);
        return Array.from({ length: 0x10000 }, (_, i) => (c.asm.written[i] ? c.asm.mem[i] : -1));
      });
      expect(a.findIndex((v, i) => v !== b[i]), name).toBe(-1);
    }
  });
  it('says what it cannot do before it is in the project', () => {
    const bytes = animFile(all['eight sprites']), made = (v: Record<string, number>) => () => asmTemplateText('spriteanim', 'kickass', v, { file: 'hero.msan', bytes });
    expect(made({ at: 0x3010 })).toThrow('multiple of 64');
    expect(made({ at: 0x1000 })).toThrow('characters\' ROM at $1000-$1fff');
    expect(made({ at: 0x0c00 })).toThrow('characters\' ROM');
    expect(made({ at: 0x3f80 })).toThrow('banks of 16 KB');
    expect(made({ at: 0x5000 })).toThrow('both have to be in the same bank');
    expect(made({ at: 0x5000, screen: 0x4400 })).not.toThrow();
    expect(made({ sprite: 1 })).toThrow('the first can be 0 at most');
    expect(made({ screen: 0x0410 })).toThrow('multiple of 1024');
    expect(() => asmTemplateText('spriteanim', 'kickass', {}, { file: 'hero.msan', bytes: new Uint8Array(50) })).toThrow('hero.msan is no sprite animation');
  });
  it('stops the build with the same when its numbers are changed in the source', () => {
    for (const lang of LANGS) for (const [was, now, why] of [['ANIM_AT = $3000', 'ANIM_AT = $3010', 'multiple of 64'], ['ANIM_AT = $3000', 'ANIM_AT = $1800', 'ROM'], ['ANIM_AT = $3000', 'ANIM_AT = $3f80', 'another of the VIC'], ['ANIM_AT = $3000', 'ANIM_AT = $5000', 'same of the VIC'], ['ANIM_SPRITE = 0', 'ANIM_SPRITE = 3', 'more sprites']]) {
      const vfs = program(lang, animFile(all['eight sprites'])), text = vfs['sprite_anim.asm'] as string;
      expect(text).toContain(was);
      expect(checkAsm({ ...vfs, 'sprite_anim.asm': text.replace(was, () => now) }, 'main.asm', lang).problems.map(p => p.msg).join('; '), `${lang} ${now}`).toContain(why);
    }
  });
});

describe.skipIf(!roms)('played in a C64', () => {
  for (const [name, d] of Object.entries(all)) it(name, () => {
    for (const sprite of [0, 8 - infoOf(animFile(d)).sprites]) {
      const { m } = on(program('kickass', animFile(d), { sprite })), order = playOrder(d, null).frames, list = order.map(f => screens(d, f)[0]);
      m.runFor(FRAME_CYCLES * 6, null);
      const got = runs(seen(m, list, order.length * d.frames[0].ticks * 2 + 2)), said = got.map(([f, n]) => `${f < 0 ? '?' : f + 1}×${n}`).join(' ');
      expect(got.every(([f]) => f >= 0), `${said}${differing(m.picture().pixels, list[0]).at}`).toBe(true);
      for (let k = 1; k < got.length; k++) expect(got[k][0], said).toBe((got[k - 1][0] + 1) % order.length);
      for (const [f, n] of got.slice(1, -1)) expect(n, said).toBe(d.frames[order[f]].ticks);
      if (order.length > 1) expect(got.length, said).toBeGreaterThan(order.length);
    }
  });
  it('goes where xpos and ypos say, past the ninth bit and out to the left', () => {
    const d = all['two by two, multicolour, with other pictures and colours in each frame'], one = { ...d, frames: [d.frames[0]] }, { m, sym } = on(program('kickass', animFile(one)));
    m.runFor(FRAME_CYCLES * 6, null);
    for (const [x, y] of [[0, 0], [230, 100], [300, 160], [-10, 30], [-30, 60], [-45, 90]]) {
      const moved = withCel(one, 0, 'l2', { px: one.frames[0].cels.l2.px, x, y }), X = x + 24;
      m.m.ram[sym('xpos')] = X & 255; m.m.ram[sym('xpos') + 1] = (X >> 8) & 255; m.m.ram[sym('ypos')] = y + 50;
      // (the next interrupt has it, and the picture after that is the first with all of it)
      m.runFor(FRAME_CYCLES * 3, null);
      const r = differing(m.picture().pixels, screens(moved)[0]);
      expect(r.n, `${x}, ${y}:${r.at}`).toBe(0);
    }
  });
  it('plays the clips as they go: one again from its beginning only when it is over', () => {
    const d = withClips(all['two by two, multicolour, with other pictures and colours in each frame'], [{ name: 'Jump', from: 1, to: 3, way: 'once' }, { name: 'Sway', from: 0, to: 2, way: 'pingpong' }]), list = [0, 1, 2, 3].map(f => screens(d, f)[0]);
    // (the clip whose number is in $02f0 is asked for in every frame, as a program does that reads the joystick; $ff: none is)
    const { m, sym } = on(program('kickass', animFile(d), { start: ['lda #$ff', 'sta $02f0', 'jsr anim.start'], each: ['lda $02f0', 'jsr anim.clip', 'jsr anim.play'] })), { ram } = m.m;
    m.runFor(FRAME_CYCLES * 5, null);
    ram[0x02f0] = 2;
    m.runFor(FRAME_CYCLES * 2, null);
    expect(runs(seen(m, list, 30)).slice(1, 7)).toEqual([[1, 3], [2, 3], [1, 3], [0, 3], [1, 3], [2, 3]]);
    ram[0x02f0] = 1;
    m.runFor(FRAME_CYCLES * 2, null);
    // (its last frame stays for the call that says that it is over)
    expect(runs(seen(m, list, 24)).slice(1, 6)).toEqual([[2, 3], [3, 4], [1, 3], [2, 3], [3, 4]]);
    // (asked for once: its last frame stays, and it says that it is over)
    m.runFor(FRAME_CYCLES * 1, null);
    ram[0x02f0] = 2; m.runFor(FRAME_CYCLES * 2, null); ram[0x02f0] = 1; m.runFor(FRAME_CYCLES * 2, null); ram[0x02f0] = 0xff;
    expect(ram[sym('ended')]).toBe(0);
    const got = runs(seen(m, list, 30));
    expect(got.slice(-2)).toEqual([[2, 3], [3, expect.any(Number)]]);
    expect(got[got.length - 1][1]).toBeGreaterThan(20);
    expect(ram[sym('ended')]).toBe(1);
  });
  it('leaves the other sprites as they are, and is off after stop until the next start', () => {
    const d = all['a sprite that is not there in some frames'], code = program('kickass', animFile(d), { sprite: 2, start: ['ldx #$1e', 'set: lda vals,x', 'sta $d000,x', 'dex', 'bpl set', 'jsr anim.start'], each: ['lda $02f0', 'bne off', 'jsr anim.play', 'jmp out', 'off: jsr anim.stop', 'jsr anim.play', 'out:'] });
    const vals = [10, 20, 30, 40, ...Array<number>(12).fill(0), 0b11100010, 0, 0, 0, 0, 0b11100011, 0, 0b01100001, 0, 0, 0, 0b10100010, 0b11000001, 0b01100010, 0];
    vals[0x11] = 0x1b; // $d011
    vals[0x16] = 0xc8; vals[0x18] = 0x15;
    const { m } = on({ ...code, 'main.asm': `${code['main.asm'] as string}vals: .byte ${vals.slice(0, 0x1f).join(', ')}\n` }), reg = (a: number) => m.m.vic.regs[a];
    m.runFor(FRAME_CYCLES * 6, null);
    const others = 0b11100011;
    expect([0x10, 0x15, 0x17, 0x1b, 0x1c, 0x1d].map(a => reg(a) & others)).toEqual([0x10, 0x15, 0x17, 0x1b, 0x1c, 0x1d].map(a => vals[a] & others));
    expect(reg(0x15) & ~others & 255).not.toBe(0);
    expect([0, 1, 2, 3].map(reg)).toEqual([10, 20, 30, 40]);
    m.m.ram[0x02f0] = 1;
    m.runFor(FRAME_CYCLES * 3, null);
    expect(reg(0x15)).toBe(vals[0x15] & others);
  });
});
