/* A picture of Paint's as a program (spec 10.12, Export; paint/show*.ts): sprites in layers over the picture and in its borders,
 * mats, characters and animations, run in the whole C64 and held pixel for pixel against what Paint shows, while the program goes on
 * with instructions of every length; the same bytes in Kick Assembler and 64tass; what a C64 has no time for is counted, and said. */
import { describe, expect, it } from 'vitest';
import { FRAME_CYCLES } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { asmBlockMarks } from '../src/asm-blocks';
import { newPaint, NONE, paintShow, playOrder, showsFast, withCel, type PaintDoc, type PaintShow } from '../src/paint';
import { BORDERS, chance, differing, dots, frames, noise, over, playsRight, roms, runs, screens, seen, started, stills, typed, busy, type Chance } from './helpers/paint-show';

const shown = (d: PaintDoc): PaintShow => { const r = paintShow(d, playOrder(d, null)); if ('problem' in r) throw new Error(r.problem); return r; };
const problem = (d: PaintDoc): string => { const r = paintShow(d, playOrder(d, null)); return 'problem' in r ? r.problem : ''; };
const sameBytes = (p: PaintShow) => {
  const c = checkAsm({ 'main.asm': p.source('64tass') }, 'main.asm', '64tass');
  expect(c.problems.map(x => `${x.line}: ${x.msg}`)).toEqual([]);
  expect(Buffer.compare(c.asm.prg!, p.program())).toBe(0);
};
/** the C64 two pictures in, when the picture stands */
const standing = (text: string) => { const m = started(text); m.runFor(FRAME_CYCLES * 12, null); return m; };

describe.skipIf(!roms)('a still picture, as the C64 shows it', () => {
  for (const [name, d, off] of stills()) it(name, () => {
    const p = shown(d), m = standing(p.source('kickass').includes('jsr pic_show\n') ? busy(p.source('kickass')) : p.source('kickass')), [want] = screens(d);
    for (let k = 0; k < 2; k++) { m.runFor(FRAME_CYCLES, null); const r = differing(m.picture().pixels, want); expect(r.n, r.at).toBe(off ? p.off : 0); }
    expect(p.off > 0).toBe(!!off);
    if (off) expect(p.notes.join(' ')).toContain(off);
    sameBytes(p);
  });
  it('FLI, AFLI, and the two that show two pictures in turn', () => {
    for (const mode of ['fli', 'afli', 'ifli', 'mci'] as const) {
      const r = chance(7), two = mode === 'ifli' || mode === 'mci', w = mode === 'afli' ? 320 : 160, cw = w / 40, lines = mode === 'mci' ? 8 : 1, px = new Uint8Array(w * 200).fill(NONE);
      for (let y = 0; y < 200; y++) for (let cx = 3; cx < 40; cx++) { const q = chance(Math.floor(y / lines) * 40 + cx), inks = [q.n(16), q.n(16)]; for (let x = 0; x < cw; x++) px[y * w + cx * cw + x] = inks[r.n(2)]; }
      const d = withCel(newPaint({ mode, name: `a "${mode}" & more`, border: 2 }), 0, 'l1', two ? { px, px2: px.slice() } : { px }), p = shown(d), m = started(p.source('kickass'));
      m.runFor(FRAME_CYCLES * 16, null);
      expect(runs(seen(m, screens(d), 6)).map(([v]) => v), mode).toEqual(two ? expect.arrayContaining([0, 1]) : [0]);
      sameBytes(p);
      expect(p.notes.length, mode).toBe(two ? 1 : 0);
    }
  });
});

describe.skipIf(!roms)('an animation: each frame in its turn, as long as it should', () => {
  const base = (o: Parameters<typeof newPaint>[0], more: Partial<PaintDoc> = {}, hold = 0.3): { d: PaintDoc; r: Chance } => { const r = chance(3), d = { ...newPaint({ name: 'moving', bg: 6, border: 14, ...o }), ...more }; return { d: withCel(d, 0, 'l1', { px: noise(d, r, hold) }), r }; };
  it('sprites with another picture in each, and a few cells behind them', () => {
    const { d, r } = base({ mode: 'mc' }), a = frames(over(d, r, { x: 100, y: 60, cols: 3, rows: 2, mc: true }), 4, 3, (x, f) => { const px = x.frames[0].cels.l1.px.slice(); for (let y = 0; y < 8; y++) px.fill(f + 1, (80 + y) * 160 + 40, (80 + y) * 160 + 44); return withCel(withCel(x, f, 'l2', { px: dots(x, 'l2', r) }), f, 'l1', { px }); }), p = shown(a);
    expect(p.notes).toEqual([]);
    expect(playsRight(a, p)).toBe('');
    sameBytes(p);
  });
  it('one that goes down and aside, out in the side border and the lower one', () => {
    const { d, r } = base({ mode: 'hires' }, BORDERS), a = frames(over(d, r, { x: 250, y: 150, cols: 2 }), 6, 2, (x, f) => withCel(x, f, 'l2', { px: x.frames[0].cels.l2.px, x: 250 + f * 9, y: 150 + f * 11 })), p = shown(a), text = p.source('kickass');
    expect(playsRight(a, p)).toBe('');
    expect(text).toContain('jsr pic_side');
    // (each way the sprites lie has code of its own, which has to be small)
    expect(text).toContain('pic_fset:');
    sameBytes(p);
  });
  it('characters that share one charset', () => {
    const { d, r } = base({ mode: 'text', cols: 12, rows: 6 }), a = frames(d, 5, 2, (x, f) => withCel(x, f, 'l1', { px: noise(x, r, 0.3) })), p = shown(a);
    expect(playsRight(a, p)).toBe('');
    sameBytes(p);
  });
  it('a mat of sprites', () => {
    const r = chance(9), d = newPaint({ mode: 'sprites', name: 'mat', cols: 3, rows: 2, hires: 1, multi: 1, bg: 11 }), fill = (x: PaintDoc, f: number): PaintDoc => x.layers.reduce((n, l) => withCel(n, f, l.id, { px: dots(n, l.id, r) }), x), a = frames(fill(d, 0), 4, 3, fill), p = shown(a);
    expect(playsRight(a, p)).toBe('');
    sameBytes(p);
  });
  it('more sprites\' pictures than the VIC has room for: each is written while the frame before is shown', () => {
    const { d, r } = base({ mode: 'hires' }), a = frames(over(d, r, { x: 20, y: 40, cols: 8 }), 16, 3, (x, f) => withCel(x, f, 'l2', { px: dots(x, 'l2', r) })), p = shown(a);
    expect(p.notes).toEqual([]);
    expect(playsRight(a, p, 1)).toBe('');
  });
  it('sprites behind the picture stay behind the same of its bits in every frame', () => {
    const { d, r } = base({ mode: 'mc' }, {}, 0.02), a = frames(over(d, r, { x: 96, y: 56, cols: 4, behind: true }), 4, 3, (x, f) => withCel(x, f, 'l1', { px: noise(x, chance(20 + f), 0.02) })), p = shown(a);
    expect(playsRight(a, p)).toBe('');
  });
  it('a long step, and one that is played once and, asked for again, from the first frame', () => {
    const { d, r } = base({ mode: 'hires' }), make = (ticks: number, clip: boolean): PaintDoc => { const a = frames(over(d, r, { x: 20, y: 40 }), 3, ticks, (x, f) => withCel(x, f, 'l2', { px: dots(x, 'l2', r) })); return clip ? { ...a, clips: [{ name: 'once', from: 0, to: 2, way: 'once' }] } : a; };
    const long = make(200, false), p = shown(long);
    expect(playsRight(long, p, 1)).toBe('');
    const once = make(4, true), q = paintShow(once, playOrder(once, once.clips[0])) as PaintShow, m = started(q.source('kickass')), list = [0, 1, 2].map(f => screens(once, f)[0]), told = () => runs(seen(m, list, 26)).filter(([f]) => f >= 0);
    expect(told().map(([f]) => f)).toEqual([0, 1, 2]);
    // a key gives the text screen back, and RUN shows it once more
    typed(m, ' '); m.runFor(FRAME_CYCLES * 15, null);
    expect([m.m.ram[0x314] | (m.m.ram[0x315] << 8), m.m.ram[1] & 7]).toEqual([0xea31, 7]);
    typed(m, 'RUN\r'); m.runFor(FRAME_CYCLES * 3, null);
    expect(told().map(([f]) => f)).toEqual([0, 1, 2]);
  });
  it('says so when more is new than is written between two pictures, and when it goes slower', () => {
    const { d, r } = base({ mode: 'mc' }), most = frames(d, 3, 8, (x, f) => withCel(x, f, 'l1', { px: noise(x, r, 0.35) })), all = frames(withCel(d, 0, 'l1', { px: noise(d, r) }), 2, 1, (x, f) => withCel(x, f, 'l1', { px: noise(x, r) }));
    expect(shown(most).notes.join(' ')).toMatch(/seen coming in, from the top down/);
    expect(shown(all).notes.join(' ')).toMatch(/goes slower there than here/);
  });
});

describe.skipIf(!roms)('an animation of characters shown fast: every frame in memory', () => {
  const how = (d: PaintDoc) => ({ ...playOrder(d, null), fast: true }), fast = (d: PaintDoc): PaintShow => { const r = paintShow(d, how(d)); if ('problem' in r) throw new Error(r.problem); return r; };
  const moving = (mode: 'text' | 'mctext' | 'ecm', n: number, ticks: number, o: object = {}): PaintDoc => {
    const r = chance(31), d = newPaint({ mode, name: 'moving', bg: 6, border: 14, cols: 20, rows: 14, ...o }), one = (x: PaintDoc) => { const px = noise(x, r, mode === 'ecm' ? 0.12 : 0.6); for (let i = 0; i < px.length; i++) if (px[i] !== NONE && px[i] !== 6) px[i] = 2; return px; };
    return frames(withCel(d, 0, 'l1', { px: one(d) }), n, ticks, (x, f) => withCel(x, f, 'l1', { px: one(x) }));
  };
  it('nothing is seen coming in where it was, and every picture is a frame as it is', () => {
    const d = moving('text', 8, 3), slow = shown(d), p = fast(d);
    expect(slow.notes.join(' ')).toMatch(/seen coming in/);
    expect(playsRight(d, slow)).not.toBe('');
    expect(p.notes).toEqual([]);
    expect(playsRight(d, p)).toBe('');
    expect(p.source('kickass')).toContain('Every frame is in memory');
    sameBytes(p);
  });
  it('twelve that have nothing in common, and no more: said in words', () => {
    const d = moving('text', 12, 2), p = fast(d), b = p.program();
    expect(playsRight(d, p)).toBe('');
    expect((b[0] | (b[1] << 8)) + b.length - 2).toBeLessThanOrEqual(0xd000);
    sameBytes(p);
    const more = moving('text', 13, 2), q = paintShow(more, how(more));
    expect('problem' in q && q.problem).toMatch(/^There is room for 12 of its 13 frames/);
  });
  it('what is alike is there once: frames with one charset are many more', () => {
    const d = newPaint({ mode: 'text', name: 'few', cols: 12, rows: 6, bg: 6 }), spot = (f: number): Uint8Array => { const px = noise(d, chance(8), 0.3); for (let y = 0; y < 8; y++) px.fill(7, (Math.floor(f / 12) * 8 + y) * 96 + (f % 12) * 8, (Math.floor(f / 12) * 8 + y) * 96 + (f % 12) * 8 + 8); return px; }, a = frames(withCel(d, 0, 'l1', { px: spot(0) }), 24, 2, (x, f) => withCel(x, f, 'l1', { px: spot(f) })), p = fast(a);
    expect(playsRight(a, p, 1)).toBe('');
    sameBytes(p);
  });
  it('colours that are not the same in each are written as it comes; wide characters, and extended colours', () => {
    const r = chance(12), d = newPaint({ mode: 'text', name: 'colours', cols: 12, rows: 6, bg: 6 }), a = frames(withCel(d, 0, 'l1', { px: noise(d, r, 0.5) }), 6, 2, (x, f) => withCel(x, f, 'l1', { px: noise(x, r, 0.5) })), p = fast(a);
    expect(p.source('kickass')).toContain('jsr pic_write');
    expect(playsRight(a, p)).toBe('');
    sameBytes(p);
    for (const mode of ['mctext', 'ecm'] as const) { const e = moving(mode, 4, 2, { cols: 10, rows: 6 }); expect(playsRight(e, fast(e)), mode).toBe(''); }
  });
  it('one that is played once; a key gives the text screen back, and RUN shows it once more', () => {
    const d = moving('text', 3, 4), p = paintShow(d, { frames: [0, 1, 2], loop: false, fast: true }) as PaintShow, m = started(p.source('kickass')), list = [0, 1, 2].map(f => screens(d, f)[0]), told = () => runs(seen(m, list, 26)).filter(([f]) => f >= 0);
    expect(told().map(([f]) => f)).toEqual([0, 1, 2]);
    typed(m, ' '); m.runFor(FRAME_CYCLES * 15, null);
    expect([m.m.ram[0x314] | (m.m.ram[0x315] << 8), m.m.ram[1] & 7]).toEqual([0xea31, 7]);
    typed(m, 'RUN\r'); m.runFor(FRAME_CYCLES * 3, null);
    expect(told().map(([f]) => f)).toEqual([0, 1, 2]);
  });
  it('is for characters alone, and leaves a still picture as it was', () => {
    const r = chance(2), mc = withCel(newPaint({ mode: 'mc', name: 'm' }), 0, 'l1', { px: noise(newPaint({ mode: 'mc' }), r, 0.2) }), two = frames(mc, 2, 4, (x, f) => withCel(x, f, 'l1', { px: noise(x, r, 0.2) })), said = (d: PaintDoc) => { const q = paintShow(d, how(d)); return 'problem' in q ? q.problem : ''; };
    expect(said(two)).toMatch(/^Only characters can be shown fast/);
    expect(said(frames(over(moving('text', 1, 2), r, { x: 40, y: 40 }), 2, 3, x => x))).toMatch(/there are sprites over them/);
    expect(showsFast(two)).toBe(false); expect(showsFast(moving('text', 1, 2))).toBe(true);
    const still = moving('text', 1, 2);
    expect(fast(still).source('kickass')).toBe(shown(still).source('kickass'));
  });
});

describe('the source of one', () => {
  const r = chance(4), d = withCel(newPaint({ mode: 'mc', name: 'Parrot', bg: 2, border: 3 }), 0, 'l1', { px: noise(newPaint({ mode: 'mc' }), r, 0.2) });
  it('has its graphics as blocks that the Assembler draws, and says what it is and where it lies', () => {
    const text = shown(over(d, r, { x: 40, y: 40, cols: 2, mc: true })).source('kickass');
    expect(asmBlockMarks([{ path: 'main.asm', text }]).marks.map(m => m.kind)).toEqual(expect.arrayContaining(['bitmap', 'sprite', 'screen']));
    expect(text.split('\n')[0]).toBe('// Parrot: a multicolour picture with 2 sprites. Made by Mimir Studio\'s Paint.');
    expect(text).toContain('Your program has to end below $4000');
  });
  it('a program alone is not more than it has to be: nothing keeps time where no interrupt has to', () => {
    const text = shown(over(d, r, { x: 40, y: 40, cols: 2 })).source('kickass');
    expect(text).not.toContain('$d012');
  });
});

describe('what a C64 cannot show', () => {
  const r = chance(5), fli = newPaint({ mode: 'fli', name: 'f' }), hires = newPaint({ mode: 'hires', name: 'h' });
  it('is said in words', () => {
    expect(problem(over(over(hires, r, { x: 0, y: 40, cols: 5 }), r, { x: 130, y: 44, cols: 5 }))).toBe('There are 10 sprites on raster line 95, and the VIC shows eight on a line.');
    expect(problem(over(fli, r, { x: 40, y: 40 }))).toMatch(/^FLI .*takes all of the C64's time on every line of the picture, and there is none for sprites/);
    expect(problem(frames(fli, 2, 5, (x, f) => withCel(x, f, 'l1', { px: new Uint8Array(160 * 200).fill(f) })))).toMatch(/none for another frame/);
  });
});
