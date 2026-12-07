/* 5.3c a file that starts itself through the system's vectors (spec 8.2, 2b): a first file that loads over BASIC's and
 * the KERNAL's vectors in RAM starts where the ones it changes lead, and the vectors are words. */
import { describe, expect, it } from 'vitest';
import { analyze, createProject, render, verify, type FileInput } from '../src';

/** what a C64 at READY has at $0300-$0333: BASIC's vectors, the SYS registers, USR's jump, and the KERNAL's vectors */
const SYSTEM = [0x8b, 0xe3, 0x83, 0xa4, 0x7c, 0xa5, 0x1a, 0xa7, 0xe4, 0xa7, 0x86, 0xae, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x48, 0xb2, 0x00,
  0x31, 0xea, 0x66, 0xfe, 0x47, 0xfe, 0x4a, 0xf3, 0x91, 0xf2, 0x0e, 0xf2, 0x50, 0xf2, 0x33, 0xf3, 0x57, 0xf1, 0xca, 0xf1,
  0xed, 0xf6, 0x3e, 0xf1, 0x2f, 0xf3, 0x66, 0xfe, 0xa5, 0xf4, 0xed, 0xf5];
/** lda #2 / sta $d020 / inc $c000 / jmp (the inc) */
const code = (at: number) => [0xa9, 0x02, 0x8d, 0x20, 0xd0, 0xee, 0x00, 0xc0, 0x4c, (at + 5) & 0xff, (at + 5) >> 8];
/** a file from `load` up to the vectors' end with the system's own values, `set` giving vectors others, then `tail` */
const boot = (load: number, set: Record<number, number>, tail: number[] = []): FileInput => {
  const b = Uint8Array.from([...SYSTEM.slice(load - 0x0300), ...tail]);
  for (const [at, to] of Object.entries(set)) { b[+at - load] = to & 0xff; b[+at - load + 1] = to >> 8; }
  return { name: 'boot.prg', load, bytes: b };
};
const run = (f: FileInput, more: { entryPoint?: number } = {}) => { const p = { ...createProject({ files: [f] }), ...more }; const A = analyze(p); return { p, A, R: render(A, p) }; };
const blocksOf = (A: ReturnType<typeof analyze>) => A.blocks.map(b => [b.type, b.start, b.end]);

describe('a file that loads over the system\'s vectors', () => {
  it('starts where BASIC\'s main loop vector leads, as Ocean\'s Miami Vice does: the vectors are words, the code after them the start', () => {
    const { p, A, R } = run(boot(0x0302, { 0x0302: 0x0334 }, code(0x0334)));
    expect(A.entry).toBe(0x0334);
    expect(A.entryKind.get(0x0334)).toBe('entry');
    expect(A.insLen[0x0302]).toBe(0);
    expect(blocksOf(A)).toEqual([['words', 0x0302, 0x030c], ['data', 0x030c, 0x0314], ['words', 0x0314, 0x0334], ['code', 0x0334, 0x033f]]);
    expect(A.log.find(l => l.cat === 'entry' && l.lvl === 'ok')?.msg).toBe('boot.prg loads over the system\'s vectors and starts itself through them: IMAIN at $0302 leads to $0334. The program starts at $0334');
    // (the load address is no entry point)
    expect(A.log.some(l => /using load address/.test(l.msg))).toBe(false);
    expect([R.labels.get(0x0302)?.name, R.labels.get(0x0314)?.name]).toEqual(['basic_vectors', 'kernal_vectors']);
    expect(verify(A, R).ok).toBe(true);
    expect(p.entryPoint ?? null).toBeNull();
  });

  it('the vectors end where the file\'s own code starts among them', () => {
    // (code from $0330, over LOAD's and SAVE's vectors)
    const f = boot(0x0302, { 0x0302: 0x0330 });
    const bytes = Uint8Array.from([...f.bytes.subarray(0, 0x0330 - 0x0302), ...code(0x0330)]);
    const { A } = run({ ...f, bytes });
    expect(A.entry).toBe(0x0330);
    expect(blocksOf(A)).toEqual([['words', 0x0302, 0x030c], ['data', 0x030c, 0x0314], ['words', 0x0314, 0x0330], ['code', 0x0330, 0x033b]]);
  });

  it('the vector the C64 goes through first is the start, the others routines, the interrupts\' interrupts', () => {
    // STOP's (for each byte loaded) before the main loop's (when the LOAD is done); the IRQ's is no start
    const tail = [...code(0x0334), 0x60, 0x40];
    const { A } = run(boot(0x02f0 + 0x10, { 0x0302: 0x0339, 0x0328: 0x0334, 0x0314: 0x0340 }, tail));
    expect(A.entry).toBe(0x0334);
    expect([A.entryKind.get(0x0334), A.entryKind.get(0x0339), A.entryKind.get(0x0340)]).toEqual(['entry', 'sub', 'irq']);
    expect(A.log.find(l => l.cat === 'entry' && l.lvl === 'ok')?.msg).toContain('ISTOP at $0328 leads to $0334, IMAIN at $0302 leads to $0339, CINV at $0314 leads to $0340. The program starts at $0334');
  });

  it('a file that changes only an interrupt\'s vector starts at its load address as before, the routine an interrupt\'s', () => {
    // $02f0: jmp $02f0 ... then the vectors with the IRQ's at the code after them
    const head = [0x4c, 0xf0, 0x02, ...new Array(13).fill(0)];
    const b = boot(0x0300, { 0x0314: 0x0334 }, [0x4c, 0x31, 0xea]);
    const { A } = run({ name: 'boot.prg', load: 0x02f0, bytes: Uint8Array.from([...head, ...b.bytes]) });
    expect(A.entry).toBe(0x02f0);
    expect(A.entryKind.get(0x0334)).toBe('irq');
    expect(A.blocks.find(x => x.start === 0x0314)).toMatchObject({ type: 'words', end: 0x0334 });
  });

  it('is not seen where the vectors are the system\'s own, where they lead out of the file, with a start set by hand, or in a copy of memory', () => {
    // the system's own values: the load address as before
    const plain = run(boot(0x0302, {}, code(0x0334))).A;
    expect(plain.entry).toBe(0x0302);
    expect(plain.log.some(l => /starts itself through them/.test(l.msg))).toBe(false);
    // a vector that leads to memory the file does not have
    expect(run(boot(0x0302, { 0x0302: 0xc000 }, code(0x0334))).A.entry).toBe(0x0302);
    // a start set by hand stands; what the vector leads to is code all the same
    const hand = run(boot(0x0302, { 0x0302: 0x0334 }, [...code(0x0334), 0xea, 0x60]), { entryPoint: 0x033f }).A;
    expect(hand.entry).toBe(0x033f);
    expect([hand.entryKind.get(0x033f), hand.insLen[0x0334]]).toEqual(['entry', 2]);
    // a file from under $0200 (the stack, the zero page: a copy of memory) is not one a LOAD starts
    const low = new Uint8Array(0x0340 - 0x0100);
    low.set(boot(0x0300, { 0x0302: 0x0334 }, code(0x0334)).bytes, 0x0200);
    const copy = run({ name: 'memory.prg', load: 0x0100, bytes: low }).A;
    expect(copy.log.some(l => /starts itself through them/.test(l.msg))).toBe(false);
  });
});

/** a file from `load` that fills the stack page with `fill` up to `upTo`, and has `tail` from there */
const stackBoot = (load: number, fill: number[], upTo: number, tail: number[]): FileInput => {
  const b: number[] = [];
  for (let a = load; a < upTo; a++) b.push(fill[(a - load) % fill.length]);
  return { name: 'boot.prg', load, bytes: Uint8Array.from([...b, ...tail]) };
};

describe('a file that loads over the stack page', () => {
  it('starts after the address it fills the stack with, as Licence to Kill\'s BOOT does: the fill is a fill, the code after it the start', () => {
    // 257 bytes of $02 from $0100, two bytes, then the code at $0203
    const { p, A, R } = run(stackBoot(0x0100, [0x02], 0x0201, [0xea, 0xea, ...code(0x0203)]));
    expect(A.entry).toBe(0x0203);
    expect(A.entryKind.get(0x0203)).toBe('entry');
    expect(A.insLen[0x0100]).toBe(0);
    expect(blocksOf(A)).toEqual([['fill', 0x0100, 0x0201], ['data', 0x0201, 0x0203], ['code', 0x0203, 0x020e]]);
    expect(A.blocks[0].reason).toBe('the stack page, which the file loads over: the KERNAL\'s LOAD returns through it, to the address after $0202');
    expect(A.log.find(l => l.cat === 'entry' && l.lvl === 'ok')?.msg).toBe('boot.prg loads over the stack page and starts itself through it: the KERNAL\'s LOAD returns through $01f8, where the file has $0202. The program starts at $0203');
    expect(A.log.some(l => /using load address/.test(l.msg))).toBe(false);
    expect(R.labels.get(0x0100)?.name).toBe('stack_return');
    expect(verify(A, R).ok).toBe(true);
    expect(p.entryPoint ?? null).toBeNull();
  });

  it('an address of two different bytes is a table of words, from where the LOAD\'s own is', () => {
    // $020f over and over from $01f0 (the code before it in the page is not the start), the code at $0210
    const { A, R } = run(stackBoot(0x01f0, [0x0f, 0x02], 0x0200, [...new Array(16).fill(0), ...code(0x0210)]));
    expect(A.entry).toBe(0x0210);
    expect(blocksOf(A).slice(0, 1)).toEqual([['words', 0x01f0, 0x0200]]);
    expect(A.blocks.find(b => b.type === 'code')).toMatchObject({ start: 0x0210 });
    expect(verify(A, R).ok).toBe(true);
  });

  it('is not seen without the same address three times around the LOAD\'s, where it leads out of the file, or with a start set by hand', () => {
    const tail = [0xea, 0xea, ...code(0x0203)];
    // a stack that was in use: other addresses beside the one at $01f8
    const used = stackBoot(0x0100, [0x02], 0x0201, tail);
    used.bytes[0x01fa - 0x0100] = 0x31; used.bytes[0x01fb - 0x0100] = 0xea;
    expect(run(used).A.entry).toBe(0x0100);
    // an address the file does not have
    const out = run(stackBoot(0x0100, [0xc0], 0x0201, tail)).A;
    expect(out.entry).toBe(0x0100);
    expect(out.log.some(l => /starts itself through it/.test(l.msg))).toBe(false);
    // a file that does not reach the LOAD's return address, and one that starts above it
    expect(run(stackBoot(0x0100, [0x02], 0x01f8, [])).A.log.some(l => /starts itself through it/.test(l.msg))).toBe(false);
    expect(run(stackBoot(0x01f8, [0x02], 0x0201, tail)).A.entry).toBe(0x01f8);
    // a start set by hand stands; what the stack leads to is code all the same
    const hand = run(stackBoot(0x0100, [0x02], 0x0201, [...tail, 0xea, 0x60]), { entryPoint: 0x020e }).A;
    expect(hand.entry).toBe(0x020e);
    expect([hand.entryKind.get(0x020e), hand.insLen[0x0203]]).toEqual(['entry', 2]);
  });
});
