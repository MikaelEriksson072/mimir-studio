/* What Paint keeps (spec 10.12): a picture saved and opened again, a file that nothing was drawn in, several pictures made the
 * frames of one, layers put together, frames moved, and a picture in another mode. */
import { describe, expect, it } from 'vitest';
import {
  addFrame, addLayer, borderPlan, borderZones, celOf, chance, changeMode, compile, CONV_FORMAT_LIST, CONV_FORMATS, CONV_MODES, copyLayer, joinFrames, layerGrid, layerMats, layerOf, matMaxCols, matMaxRows, mergeDown, mergeProblem, moveFrames, newPaint, NONE, openPaint,
  OVER_ROWS_MAX, PAINT_FRAMES_MAX, PAINT_LAYERS_MAX, PAINT_MODE_LIST, PAINT_MODES, paintBytes, paintGif, paintMatOf, paintOfBorder, paintSaves, paintSheet, paintView, readGfxPic, readPaint, reshapeMat, resizePaint, reverseFrames, setLayer, withCel, writePaint,
  type BorderPicture, type BorderShape, type BorderStrip, type Cel, type ConvMode, type ConvPicture, type PaintDoc, type PaintMode, type PaintSprites,
} from '../src';
import { endsAt } from '../src/c64/border-plan';

const bytes = (n: number, r: () => number, max = 256) => Uint8Array.from({ length: n }, () => Math.floor(r() * max));
const anyPicture = (mode: ConvMode, r: () => number): ConvPicture => ({ mode, bitmap: bytes(8000, r), screens: [bytes(1000, r)], color: CONV_MODES[mode].wide ? bytes(1000, r, 16) : new Uint8Array(1000), bg: Math.floor(r() * 16) });
const ok = (d: PaintDoc | { problem: string }): PaintDoc => { if ('problem' in d) throw new Error(d.problem); return d; };
/** a document without its pixels, and those by themselves (toEqual takes long over them) */
function apart(d: PaintDoc): { rest: unknown; data: Uint8Array[] } { const data: Uint8Array[] = []; return { rest: JSON.parse(JSON.stringify(d, (_, v: unknown) => (v instanceof Uint8Array ? { bytes: v.length, n: data.push(v) } : v))), data }; }
/** a picture saved and opened: it is the same */
function again(d: PaintDoc, name: string = d.mode): PaintDoc {
  const e = ok(readPaint(writePaint(d))), a = apart(e), b = apart(d);
  expect(a.rest, name).toEqual(b.rest);
  expect(a.data.every((v, i) => Buffer.compare(v, b.data[i]) === 0), name).toBe(true);
  return e;
}
/** a layer drawn in: the colour at each of its pixels */
function drawn(d: PaintDoc, id: string, at: (x: number, y: number) => number, f = 0): PaintDoc {
  const l = layerOf(d, id)!, c = celOf(d, f, l), g = layerGrid(d, l, c), px = Uint8Array.from({ length: g.w * g.h }, (_, i) => at(i % g.w, Math.floor(i / g.w)));
  return withCel(d, f, id, { ...c, px, ...(c.px2 ? { px2: px.slice() } : {}) });
}
/** what is drawn, as it is meant: the limits left aside. `from`: the screen's pixels before it are not asked about */
function seen(d: PaintDoc, f = 0, from = 0): Uint8Array[] {
  const { a, b, field: g } = paintView(d, compile(d, f), { drawn: true }), all = b ? [a, b] : [a];
  if (from) for (const v of all) for (let y = 0; y < d.h; y++) v.fill(0, (y - g.y) * g.w - g.x, (y - g.y) * g.w - g.x + from);
  return all;
}
const same = (a: Uint8Array[], b: Uint8Array[]): boolean => a.length === b.length && a.every((v, k) => Buffer.compare(v, b[k]) === 0);

describe('saved and opened again', () => {
  it('a picture with sprites in its borders, of every shape those have', () => {
    const r = chance(21), strips: (BorderStrip | null)[] = [null, ...(['mc', 'hires', 'both'] as const).flatMap(layers => [false, true].flatMap(wide => [false, true].map(tall => ({ layers, wide, tall }))))];
    let n = 0;
    for (const side of strips) for (const ends of strips) {
      if (!side && !ends) continue;
      const shape: BorderShape = { side, ends: ends ? { ...ends, x: endsAt(ends, side, 192).x } : null };
      const p: BorderPicture = { picture: anyPicture(n & 1 ? 'hires' : 'mc', r), shape, sprites: borderZones(shape).map(z => bytes(z.cols * z.rows * (z.hires + z.multi) * 64, r)), mc: bytes(borderPlan(shape).bands * 2, r, 16), border: n % 16 };
      again(paintOfBorder(p, { name: `${n++}` }), JSON.stringify(shape));
    }
    expect(n).toBe(168);
  });
  it('sprites over the whole screen and its borders', () => {
    for (const tall of [false, true]) {
      const a = addLayer(newPaint({ mode: 'mc' }), { sprites: { x: -32, y: -41, cols: 8, rows: tall ? 7 : OVER_ROWS_MAX, mc: true, wide: true, tall } }), d = drawn(a.doc, a.id, (x, y) => (x + y) % 16);
      expect(layerOf(d, a.id)!.sprites!.rows).toBe(tall ? 7 : 14);
      again(d);
      // (a file of sprites can be just that, and has it)
      const [{ mat }] = layerMats(d, 0), file = ok(openPaint('x.mspr', paintBytes(d, 0, `layer:${a.id}`)));
      expect([mat.whole, mat.cols, mat.rows]).toEqual([true, 8, tall ? 7 : 14]);
      expect(Buffer.compare(compile(file, 0).sprites[0].sprites, mat.sprites)).toBe(0);
    }
  });
  it('sprites that are more than a file of them has room for are in several', () => {
    for (const s of [{ cols: 3, rows: 14 }, { cols: 8, rows: 2, wide: true }, { cols: 8, rows: 9, wide: true, tall: true, mc: true }] as Partial<PaintSprites>[]) {
      const r = chance(4), a = addLayer(newPaint({ mode: 'mc' }), { name: 'Cat', sprites: s }), l = layerOf(a.doc, a.id)!.sprites!, d = drawn(a.doc, a.id, () => (r() < 0.5 ? 1 : NONE)), all = compile(d, 0).sprites[0].sprites, parts = layerMats(d, 0), saves = paintSaves(d).filter(k => k.id.startsWith('layer:'));
      expect(parts.length).toBe(Math.ceil(l.cols / matMaxCols(l.wide)) * Math.ceil(l.rows / matMaxRows(l.tall)));
      expect(saves.map(k => k.id).sort()).toEqual(parts.map(p => `layer:${p.id}`).sort());
      const got = new Set<string>();
      for (const p of parts) {
        const g = readGfxPic(paintBytes(d, 0, `layer:${p.id}`));
        if ('problem' in g || g.kind !== 'sprites') throw new Error('no sprites');
        expect([g.mat.cols, g.mat.rows]).toEqual([p.mat.cols, p.mat.rows]);
        for (let i = 0; i < g.mat.sprites.length; i += 64) got.add([...g.mat.sprites.subarray(i, i + 63)].join());
      }
      for (let i = 0; i < all.length; i += 64) expect(got.has([...all.subarray(i, i + 63)].join())).toBe(true);
      expect(got.size).toBe(all.length / 64);
    }
  });
  it('as many layers as there can be, and no more', () => {
    let d = newPaint({ mode: 'hires' });
    while (d.layers.length < PAINT_LAYERS_MAX) d = copyLayer(d, 'l1').doc;
    expect(copyLayer(d, 'l1').doc).toBe(d);
    expect(again(d).layers.length).toBe(PAINT_LAYERS_MAX);
  });
});

describe('characters and sprites alone', () => {
  /** a file of them, with the address it loads at or none */
  const file = (n: number, head: number, r: () => number): Uint8Array => { const b = bytes(head + n, r); if (head) { b[0] = 0x00; b[1] = 0x30; } return b; };
  const cases: [name: string, bytes: number, head: 0 | 2][] = [['a.spr', 64, 2], ['b.spr', 64 * 5, 0], ['c.spr', 64 * 7 - 1, 2], ['c1.spr', 63, 2], ['c2.spr', 64 * 2 - 1, 0], ['d.spr', 64 * 200, 2], ['e.64c', 2048, 2], ['f.64c', 59 * 8, 2], ['g.chr', 300 * 8, 0], ['h.chr', 1024, 0], ['i.64c', 600 * 8, 2]];
  it.each(cases)('%s (%i bytes) is saved with the bytes it was opened with', (name, n, head) => {
    const r = chance(n + head), b = file(n, head, r), id = name.endsWith('.spr') ? 'sprites' : 'chars', each = id === 'sprites' ? 64 : 8;
    for (const d of [ok(openPaint(name, b)), again(ok(openPaint(name, b)))]) {
      const parts = d.frames.map((_, f) => paintBytes(d, f, id));
      expect(Buffer.compare(Buffer.concat([b.subarray(0, head), ...parts.map(p => p.subarray(head))]), b)).toBe(0);
      // (each part of a file with more of them than a frame has loads where it lies in it)
      if (head) parts.reduce((at, p) => { expect(p[0] + p[1] * 256).toBe(at & 0xffff); return at + p.length - 2; }, 0x3000);
      // a pixel drawn in the second of them: that one alone is another
      const l = d.layers[0], c = celOf(d, 0, l), g = layerGrid(d, l, c), k = Math.min(1, Math.ceil(n / each) - 1), x = k * (id === 'sprites' ? g.w / l.sprites!.cols : 8), px = c.px.slice();
      for (let i = 0; i < (id === 'sprites' ? 12 : 8); i++) px[x + i] = px[x + i] === NONE || px[x + i] === d.bg ? (l.sprites?.mc ? d.mc[0] : 1) : NONE;
      const now = paintBytes(withCel(d, 0, l.id, { ...c, px }), 0, id);
      expect(now.length).toBe(parts[0].length);
      for (let i = 0; i < now.length; i++) if (i < head || Math.floor((i - head) / each) !== k) expect(now[i], `byte ${i}`).toBe(parts[0][i]);
      expect(Buffer.compare(now, parts[0])).not.toBe(0);
    }
  });
  it('one more drawn after the last of them makes the file longer, by as many as it takes', () => {
    const r = chance(5), b = file(10 * 8, 2, r), d = ok(openPaint('x.64c', b)), e = drawn(d, 'l1', (x, y) => (y >> 3 === 0 && x >> 3 === 12 && (y & 7) < 4 ? 1 : d.frames[0].cels.l1.px[y * 128 + x])), now = paintBytes(e, 0, 'chars');
    expect(now.length).toBe(2 + 13 * 8);
    expect(Buffer.compare(now.subarray(0, 82), b)).toBe(0);
    expect([...now.subarray(2 + 12 * 8)]).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  });
  it('sprites that share other colours than those of the file are made for the ones they share', () => {
    const r = chance(8), d = ok(openPaint('x.spr', file(64 * 4, 0, r), { mc: true, colours: { bg: 0, fg: 5, mc1: 2, mc2: 6 } })), e = { ...d, mc: [6, 2] }, mat = paintMatOf(e, 0)!, now = compile(e, 0);
    expect(now.bad).toBe(0);
    expect([...mat.mc.subarray(0, 2)]).toEqual([6, 2]);
    expect(same([paintView(e, now, {}).a], seen(d))).toBe(true);
    // (and with the file's own again they are the file's again)
    expect(Buffer.compare(paintMatOf({ ...e, mc: d.mc }, 0)!.sprites, paintMatOf(d, 0)!.sprites)).toBe(0);
  });
});

describe('several pictures as the frames of one', () => {
  /** a picture with layers of all kinds */
  function any(mode: PaintMode, r: () => number, n: number, bg: number): PaintDoc {
    let d = newPaint({ mode, bg, name: `p${n}`, ...(mode === 'sprites' ? { cols: 2, rows: 2, hires: 0, multi: 1 } : {}) });
    const room = mode === 'sprites' ? 2 : Math.floor(r() * 4);
    for (let k = 0; k < room; k++) {
      const s: Partial<PaintSprites> | undefined = mode === 'sprites' ? { mc: k > 0 } : r() < 0.5 ? { x: Math.floor(r() * 200), y: Math.floor(r() * 100), cols: 1 + Math.floor(r() * 2), rows: 1, mc: r() < 0.5, behind: false } : undefined, a = addLayer(d, { name: `${n}.${k}`, ...(s ? { sprites: s } : {}) });
      d = mode !== 'sprites' && r() < 0.25 ? setLayer(a.doc, a.id, { visible: false }) : a.doc;
    }
    for (let i = Math.floor(r() * 3); i > 0; i--) d = addFrame(d, 1, null);
    const from = ['fli', 'afli', 'ifli'].includes(mode) ? 24 : 0;
    d.frames.forEach((_, f) => { for (const l of d.layers) { const c = Math.floor(r() * 16), to = Math.floor(r() * 30), { pw } = layerGrid(d, l); d = drawn(d, l.id, (x, y) => (y % 40 < to && (l.sprites || x * pw >= from) ? (x + y) % 3 ? c : (c + 1) % 16 : NONE), f); if (l.sprites && !d.mat && r() < 0.5) d = withCel(d, f, l.id, { ...d.frames[f].cels[l.id], x: Math.floor(r() * 250), y: Math.floor(r() * 150) }); } });
    return d.frames.length > 1 ? { ...d, clips: [{ name: `c${n}`, from: 0, to: d.frames.length - 1, way: 'loop' }] } : d;
  }
  it('each is seen as it was, in every mode, whatever layers and background it has', () => {
    for (const mode of PAINT_MODE_LIST) {
      const r = chance(300 + PAINT_MODE_LIST.indexOf(mode)), black = mode === 'afli';
      for (let t = 0; t < 4; t++) {
        const list = [0, 1, 2].map(n => any(mode, r, n, black || mode === 'sprites' ? 0 : Math.floor(r() * 16))), { doc, left, cut } = joinFrames(list);
        expect([mode, left, cut]).toEqual([mode, 0, 0]);
        let at = 0;
        for (const d of list) {
          // (where nothing can be drawn there is the background alone, the first picture's: FLI's first columns, and the first pixel
          // of the second of two pictures, which lies one to the right)
          const from = (CONV_MODES[mode as ConvMode]?.bug ? 24 : 0) + PAINT_MODES[mode].fields - 1;
          for (let f = 0; f < d.frames.length; f++) expect(same(seen(doc, at + f, from), seen(d, f, from)), `${mode}, ${t}: ${d.name}, frame ${f}`).toBe(true);
          if (d.clips[0]) expect(doc.clips).toContainEqual({ ...d.clips[0], from: at, to: at + d.frames.length - 1 });
          at += d.frames.length;
        }
        expect(doc.frames.length).toBe(at);
        again(doc);
      }
    }
  });
  it('a layer that is the same in every frame is no longer that when the next has its own', () => {
    const a = setLayer(drawn(newPaint({ mode: 'hires' }), 'l1', () => 1), 'l1', { still: true }), b = drawn(newPaint({ mode: 'hires' }), 'l1', () => 2), { doc } = joinFrames([a, b]), px = celOf(doc, 1, doc.layers[0]).px;
    expect([doc.layers[0].still, doc.frames[0].cels.l1.px[0], px[0]]).toEqual([false, 1, 2]);
    // (one they have none of goes on in theirs)
    const back = addLayer(a, { name: 'Over', sprites: { cols: 1, rows: 1 } }), c = setLayer(drawn(back.doc, back.id, () => 3), back.id, { still: true }), j = joinFrames([c, b]).doc;
    expect([layerOf(j, back.id)!.still, celOf(j, 1, layerOf(j, back.id)!).px[0]]).toEqual([true, 3]);
  });
  it('says which there is no room for, and how many frames', () => {
    const a = newPaint({ mode: 'mc' });
    expect(joinFrames([a, newPaint({ mode: 'hires' }), a])).toMatchObject({ left: 1, cut: 0 });
    const many = { ...a, frames: Array.from({ length: PAINT_FRAMES_MAX - 1 }, () => a.frames[0]) }, j = joinFrames([many, addFrame(a, 1, 0), a]);
    expect([j.doc.frames.length, j.left, j.cut]).toEqual([PAINT_FRAMES_MAX, 0, 2]);
    expect(joinFrames([newPaint({ mode: 'text', cols: 10, rows: 5 }), newPaint({ mode: 'text', cols: 10, rows: 6 })]).left).toBe(1);
  });
});

describe('a layer put into the one under it', () => {
  const over = (s: Partial<PaintSprites>, d = newPaint({ mode: 'hires' })) => addLayer(d, { sprites: { cols: 1, rows: 1, mc: false, ...s } });
  it('is seen as before, sprites over sprites too, where there is room for them', () => {
    const r = chance(61);
    for (let t = 0; t < 30; t++) {
      const wide = r() < 0.3, tall = r() < 0.3, mc = r() < 0.4, a = over({ x: 40, y: 50, cols: 1 + Math.floor(r() * 2), rows: 1 + Math.floor(r() * 2), wide, tall, mc }), step = (mc ? 2 : 1) * (wide ? 2 : 1), b = over({ x: 40 + step * Math.floor(r() * 60 / step) - step * Math.floor(30 / step), y: 50 + (tall ? 2 : 1) * (Math.floor(r() * 30) - 15), cols: 1, rows: 1, wide, tall, mc }, a.doc);
      let d = drawn(b.doc, a.id, (x, y) => ((x + y) % 5 ? 2 : NONE)); d = drawn(d, b.id, (x, y) => ((x ^ y) & 4 ? 7 : NONE));
      const m = mergeDown(d, b.id);
      expect(mergeProblem(d, b.id)).toBeNull();
      expect([m.doc.layers.length, m.lost]).toEqual([2, 0]);
      expect(same(seen(m.doc), seen(d)), `${t}`).toBe(true);
      again(m.doc);
    }
  });
  it('sprites in the picture: what is drawn over the screen, and it says what was not', () => {
    const a = over({ x: -12, y: 20 }), d = drawn(drawn(a.doc, a.id, () => 5), 'l1', x => (x < 10 ? 1 : NONE)), m = mergeDown(d, a.id);
    expect([m.doc.layers.length, m.lost]).toEqual([1, 12 * 21]);
    expect(same(seen(m.doc).map(v => v.slice()), [paintView(m.doc, compile(m.doc, 0), { drawn: true }).a])).toBe(true);
    const px = celOf(m.doc, 0, m.doc.layers[0]).px;
    expect([px[20 * 320], px[20 * 320 + 11], px[20 * 320 + 12], px[19 * 320]]).toEqual([5, 5, NONE, 1]);
  });
  it('behind what is drawn stays behind it', () => {
    const a = over({ x: 0, y: 0, behind: true }), d = drawn(drawn(a.doc, a.id, () => 5), 'l1', x => (x % 2 ? 1 : NONE)), i = d.layers.findIndex(l => l.id === a.id);
    expect(i).toBe(1);
    expect([...celOf(mergeDown(d, a.id).doc, 0, d.layers[0]).px.subarray(0, 4)]).toEqual([5, 1, 5, 1]);
  });
  it('two pictures shown in turn have it in the same place', () => {
    const a = over({ x: 41, y: 30, cols: 2 }, newPaint({ mode: 'ifli' })), d = drawn(a.doc, a.id, (x, y) => (x >> 2) % 2 && y < 9 ? 3 : NONE), m = mergeDown(d, a.id).doc, v = paintView(m, compile(m, 0), { drawn: true });
    // (the first has pixels of two from an even one on, the second from an odd one: each has the sprite's pixel where it begins)
    const was = seen(d)[0], w = v.field.w, at = (x: number, y: number) => (y - v.field.y) * w + x - v.field.x;
    for (let y = 30; y < 39; y++) for (let x = 41; x < 88; x++) { if (!(x & 1) && was[at(x, y)] === was[at(x + 1, y)]) expect(v.a[at(x, y)], `${x},${y}`).toBe(was[at(x, y)]); if ((x & 1) && was[at(x, y)] === was[at(x + 1, y)]) expect(v.b![at(x, y)], `${x},${y} b`).toBe(was[at(x, y)]); }
  });
  it('is left where it is when it cannot be done, and why is said', () => {
    const a = over({ x: 0, y: 0 }), no = (d: PaintDoc, id: string) => { expect(mergeDown(d, id).doc).toBe(d); return mergeProblem(d, id); };
    expect(no(a.doc, 'l1')).toMatch(/none under it/);
    expect(no(setLayer(a.doc, 'l1', { locked: true }), a.id)).toMatch(/‘Layer 1’ is locked/);
    expect(no(setLayer(a.doc, a.id, { visible: false }), a.id)).toMatch(/is not shown/);
    const far = over({ x: 300, y: 0 }, a.doc), d = drawn(drawn(far.doc, a.id, () => 1), far.id, () => 2);
    expect(no(d, far.id)).toMatch(/14 × 1 sprites/);
    const back = over({ x: 0, y: 0, behind: true }, a.doc);
    expect(no(back.doc, back.id)).toMatch(/behind what is drawn/);
  });
});

describe('frames in another order', () => {
  /** six frames that each say which they are, and a clip */
  const six = (from: number, to: number): PaintDoc => { const d = addFrame(newPaint({ mode: 'hires' }), 1, null, 5); return { ...d, frames: d.frames.map((f, i) => ({ ...f, ticks: i + 1 })), clips: [{ name: 'a', from, to, way: 'loop' }] }; };
  const of = (d: PaintDoc): number[] => d.frames.slice(d.clips[0].from, d.clips[0].to + 1).map(f => f.ticks - 1), list = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  it('a clip has the frames it had', () => {
    for (let from = 0; from < 6; from++) for (let to = from; to < 6; to++) for (let a = 0; a < 6; a++) for (let b = a; b < 6; b++) for (let at = 0; at <= 6; at++) {
      const d = six(from, to), m = moveFrames(d, a, b, at), now = of(m), was = list(from, to), moved = list(a, b), name = `clip ${from}–${to}, ${a}–${b} before ${at}`;
      expect(m.frames.map(f => f.ticks).sort(), name).toEqual([1, 2, 3, 4, 5, 6]);
      if (m === d) continue;
      const all = was.every(f => moved.includes(f)), none = !was.some(f => moved.includes(f)), inside = at > from && at <= to;
      // (all of them moved, or none: the same ones; those put down between two of its own are in it too)
      if (all || (none && !inside)) expect(now, name).toEqual(was);
      else if (none) expect([...now].sort(), name).toEqual([...was, ...moved].sort());
      else if (moved.every(f => was.includes(f)) && at >= from && at <= to + 1) expect([...now].sort(), name).toEqual(was);
      else for (const f of was) if (!moved.includes(f)) expect(now, name).toContain(f);
    }
  });
  it('turned round with them', () => {
    expect(of(reverseFrames(six(2, 4), 0, 5))).toEqual([4, 3, 2]);
    expect(of(reverseFrames(six(0, 1), 0, 3))).toEqual([1, 0]);
    expect(reverseFrames(six(2, 4), 3, 5).clips[0]).toMatchObject({ from: 2, to: 4 });
  });
});

describe('another mode', () => {
  it('a charset has as many characters as the mode, the first ones', () => {
    for (const a of ['text', 'mctext', 'ecm'] as const) for (const b of ['text', 'mctext', 'ecm'] as const) {
      const d = drawn(newPaint({ mode: a, sheet: true }), 'l1', (x, y) => (x < 64 && y < 24 && (x >> 3) + (y >> 3) & 1 ? 1 : NONE)), e = changeMode(d, b);
      expect([a, b, e.w, e.h, e.sheet]).toEqual([a, b, 128, b === 'ecm' ? 32 : 128, true]);
      again(e);
      expect(compile(e, 0).bad).toBe(0);
      expect(Buffer.compare(paintBytes(e, 0, 'chars').subarray(0, 2 + 48 * 8), paintBytes(d, 0, 'chars').subarray(0, 2 + 48 * 8))).toBe(0);
    }
  });
  it('keeps the background: in the file when one of the mode has it, and else drawn', () => {
    const d = drawn(newPaint({ mode: 'mc', bg: 6 }), 'l1', (x, y) => (y < 20 && x > 20 ? 1 : NONE));
    expect(changeMode(d, 'fli')).toMatchObject({ format: 'bml', bg: 6 });
    expect(same(seen(changeMode(d, 'fli')), seen(d))).toBe(true);
    const f = changeMode(d, 'fli', 'fli'), px = celOf(f, 0, f.layers[0]).px;
    // (black in the file: what was blue is drawn blue, where FLI can draw)
    expect([f.format, f.bg, px[100 * 160 + 11], px[100 * 160 + 12], px[10 * 160 + 50]]).toEqual(['fli', 0, NONE, 6, 1]);
    for (const format of CONV_FORMAT_LIST) { const { mode, black } = CONV_FORMATS[format], e = changeMode(d, mode, format); expect([format, e.format, e.bg]).toEqual([format, format, black ? 0 : 6]); }
  });
  it('frames that have the same pixels still have them, and take no more room', () => {
    const a = addLayer(newPaint({ mode: 'ifli' }), { sprites: { cols: 1, rows: 1, mc: false } }), d = addFrame(drawn(drawn(a.doc, 'l1', x => x % 16), a.id, () => 1), 1, 0, 30), one = (e: PaintDoc) => new Set(e.frames.flatMap(f => Object.values(f.cels).flatMap((c: Cel) => [c.px, ...(c.px2 ? [c.px2] : [])]))).size;
    expect(one(d)).toBe(3);
    for (const mode of PAINT_MODE_LIST) if (PAINT_MODES[mode].kind === 'picture') expect([mode, one(changeMode(d, mode))]).toEqual([mode, mode === 'ifli' || mode === 'mci' ? 3 : 2]);
    expect(one(setLayer(d, a.id, { sprites: { cols: 3, mc: true } }))).toBe(3);
    const text = addFrame(drawn(newPaint({ mode: 'text' }), 'l1', () => 1), 1, 0, 30), mat = addFrame(drawn(newPaint({ mode: 'sprites', cols: 2, rows: 2, multi: 1 }), 'l1', () => 1), 1, 0, 30);
    expect([one(resizePaint(text, 20, 10)), one(reshapeMat(mat, { ...mat.mat!, cols: 3 }))]).toEqual([1, 1]);
  });
});

describe('pictures of this computer', () => {
  it('a sheet that there is no memory for is not begun', () => {
    const d = addFrame(newPaint({ mode: 'hires' }), 1, 0, 199), how = { scale: 4, border: false, clear: false, across: 10 };
    expect(() => paintSheet(d, d.frames.map((_, i) => i), how)).toThrow(/200 frames of 1,280 × 800 pixels/);
    expect(paintSheet(d, [0, 1], how).length).toBeGreaterThan(100);
  });
  it('a GIF made larger is the small one with each pixel several times', () => {
    const r = chance(2); let d = newPaint({ mode: 'text', cols: 3, rows: 2 });
    for (let i = 0; i < 3; i++) { d = i ? addFrame(d, i, null) : d; d = drawn(d, 'l1', (x, y) => (Math.floor(x / 8) === i && y < 8 ? 1 + Math.floor(r() * 2) : NONE), i); }
    for (const scale of [1, 3]) { const b = paintGif(d, [0, 1, 2], { scale, border: false, clear: false, loop: true }); expect([b[6] | (b[7] << 8), b[8] | (b[9] << 8)]).toEqual([24 * scale, 16 * scale]); }
  });
});
