/* The re-assembler's debugger (spec 13.2c): the project's program run in Mimir's 6510 and in the whole C64. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ACCESS_READ, ACCESS_WRITE, accessMask, accessOf, accessStops, deserializeProject, nextAccess, serializeProject, toggleAccessStop, asmMachineMemory, reasmRunFindings, findBlock, RunTrace, entersWritten, writtenAround, reasmProfile, profileAddrOf, profileLineOf, PROFILE_LISTING, analyze, asmLoopAt, asmLoopLeft, createProject, openC64File, reasmC64, reasmCallSite, reasmDebugProgram, reasmMachine, reasmStartText, startsAsItLoads, FRAME_CYCLES, type FileInput, type ReasmDebugProgram } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

const STUB = '.pc = $0801\n.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00\n';
/** 10 SYS2061: a loop that counts X to 3 through a routine, then prints A with the KERNAL's CHROUT and returns */
const COUNT = fromSource('count.prg', `${STUB}.pc = $080d
start:  ldx #0
loop:   jsr bump
        cpx #3
        bne loop
        lda #$41
        jsr $ffd2
        rts
bump:   inx
        stx $c000
        rts
`);
/** a second file, loaded elsewhere */
const DATA: FileInput = { name: 'data.prg', load: 0x3000, bytes: Uint8Array.from([1, 2, 3, 4]) };

const programOf = (files: FileInput[], more: Parameters<typeof reasmDebugProgram>[1] = {}, o: Parameters<typeof reasmDebugProgram>[2] = {}) => {
  const p = createProject({ name: 'p', files });
  return reasmDebugProgram(analyze(p), more, o);
};
const ok = (r: ReturnType<typeof programOf>): ReasmDebugProgram => { if ('problem' in r) throw new Error(r.problem); return r; };

describe('the re-assembler\'s program for a debugger', () => {
  it('starts with RUN where its BASIC line\'s SYS goes, its files where they load', () => {
    const p = ok(programOf([COUNT, DATA]));
    expect(p.start).toBe('run');
    expect(p.entry).toBe(0x080d);
    expect(p.entryFrom).toBe('basic');
    expect(p.check.written[0x0801]).toBe(1);
    expect([...p.check.mem.subarray(0x3000, 0x3004)]).toEqual([1, 2, 3, 4]);
    expect(p.check.written[0x3004]).toBe(0);
    // its instructions as the listing has them
    expect(p.check.ops[0x080d]).toBe(1);
    expect(p.check.ops[0x080e]).toBe(0);
  });

  it('starts where it is asked to, or at the project\'s program start with its $01', () => {
    const here = ok(programOf([COUNT], {}, { from: 0x080f }));
    expect(here).toMatchObject({ start: 'sys', entry: 0x080f, entryFrom: 'label' });
    const set = ok(programOf([COUNT], { entryPoint: 0x080f, entryPort: 0x35 }));
    expect(set).toMatchObject({ start: 'sys', entry: 0x080f, port: 0x35 });
    // (a start outside the bytes is not the project's)
    expect(ok(programOf([COUNT], { entryPoint: 0x9000 })).start).toBe('run');
  });

  it('says why a program cannot be debugged', () => {
    expect(programOf([COUNT], {}, { from: 0x4000 })).toEqual({ problem: expect.stringContaining('$4000 is not in the program\'s bytes') });
    // (a chip of a cartridge whose image cannot be read; a cartridge project is in reasm-debug-cart.test.ts)
    expect(programOf([{ ...COUNT, chip: 0 }], { cart: { name: 'x.crt', crt: new Uint8Array(0) } })).toEqual({ problem: expect.stringContaining('The cartridge image cannot be read') });
    const basic = fromSource('basic.prg', '.pc = $0801\n.byte $0b, $08, $0a, $00, $99, $22, $48, $49, $22, $00, $00, $00\n');
    expect(programOf([basic])).toEqual({ problem: expect.stringContaining('BASIC with no SYS') });
  });

  it('says how Mimir\'s C64 starts it, for the Explorer\'s Program start: RUN, SYS with its $01, LOAD, or why it cannot', () => {
    const A = (files: FileInput[]) => analyze(createProject({ name: 'p', files }));
    expect(reasmStartText(A([COUNT, DATA]), {}, null)).toEqual({ text: 'Mimir\'s C64 puts it in memory as LOAD leaves it and types RUN at READY (the BASIC line\'s SYS 2061)' });
    expect(reasmStartText(A([COUNT]), { entryPoint: 0x080f }, null)).toEqual({ text: 'Mimir\'s C64 puts it in memory and types SYS2063 at READY' });
    expect(reasmStartText(A([COUNT]), { entryPoint: 0x080f, entryPort: 0x35 }, null).text).toBe('Mimir\'s C64 puts it in memory and types SYS2063 at READY; at $080f it sets $01 = $35');
    // (a file that starts itself as it loads is loaded with LOAD, unless the project has a start of its own in it)
    expect(reasmStartText(A([COUNT]), {}, 'LOAD"BOOT",8,1').text).toBe('Mimir\'s C64 types LOAD"BOOT",8,1 at READY, and the file starts itself as the KERNAL loads it');
    expect(reasmStartText(A([COUNT]), {}, 'LOAD').text).toBe('Mimir\'s C64 types LOAD at READY with the tape wound to the file, and the file starts itself as the KERNAL loads it');
    expect(reasmStartText(A([COUNT]), { entryPoint: 0x080f }, 'LOAD"BOOT",8,1').text).toContain('types SYS2063 at READY');
    const basic = fromSource('basic.prg', '.pc = $0801\n.byte $0b, $08, $0a, $00, $99, $22, $48, $49, $22, $00, $00, $00\n');
    expect(reasmStartText(A([basic]), {}, null)).toEqual({ text: expect.stringMatching(/^Mimir's C64 cannot start it: The program is BASIC with no SYS/), warn: true });
    // which files start themselves as they load: over the system's vectors, or from a disk over the LOAD's return address
    const f = (load: number, n: number) => ({ load, bytes: new Uint8Array(n) });
    expect([startsAsItLoads(f(0x0302, 50), true), startsAsItLoads(f(0x0302, 50), false)]).toEqual([true, true]);
    expect([startsAsItLoads(f(0x0100, 257), true), startsAsItLoads(f(0x0100, 257), false)]).toEqual([true, false]);
    expect([startsAsItLoads(f(0x0334, 100), true), startsAsItLoads(f(0x0801, 100), true), startsAsItLoads(f(0x0200, 0x8f), true)]).toEqual([false, false, false]);
  });

  it('runs in Mimir\'s 6510: stepping, over a JSR, a loop to its end, the KERNAL\'s printing on its screen', () => {
    const p = ok(programOf([COUNT], {}, { labels: new Map([[0x080d, 'start'], [0x080f, 'loop']]) }));
    const m = reasmMachine(p);
    expect(m.cpu.pc).toBe(0x080d);
    expect(m.check.labels.get(0x080f)).toBe('loop');
    m.step();
    expect(m.cpu.pc).toBe(0x080f);
    // into the routine: its return is on the stack, to the instruction after the JSR
    m.step();
    expect(m.cpu.pc).toBe(0x081c);
    expect(m.stack().find(e => e.ret && e.ret.by !== 'start')?.ret?.to).toBe(0x0812);
    // out of it, then the loop to its end
    expect(m.runUntil(x => x.cpu.lastOp === 0x60, 100)).toBe('stopped');
    const loop = asmLoopAt(a => m.peek(a), m.cpu.pc)!;
    expect(loop).toMatchObject({ from: 0x080f });
    expect(m.runUntil(asmLoopLeft(loop, m.cpu.s), 1000)).toBe('stopped');
    expect(m.cpu.x).toBe(3);
    expect(m.peek(0xc000)).toBe(3);
    // to the end: CHROUT printed on the run's screen, the run returned
    expect(m.runUntil(null, 1000)).toBe('ended');
    expect(m.end).toBe('rts');
    expect(m.screen.state().codes[0]).toBe(0x01);
  });

  it('does not start a memory-only run outside the program\'s bytes', () => {
    const p = ok(programOf([COUNT]));
    expect(() => reasmMachine({ ...p, entry: 0xe000, check: { ...p.check, entry: 0xe000 } })).toThrow('memory only has no ROMs');
  });
});

describe.skipIf(!roms)('the re-assembler\'s program in the whole C64', () => {
  it('is loaded with its files, started with RUN and stopped at its first instruction', () => {
    const p = ok(programOf([COUNT, DATA]));
    const m = reasmC64(p, { roms: roms! });
    expect(m.typed).toBe('RUN');
    expect(m.cpu.pc).toBe(0x080d);
    expect([...m.m.ram.subarray(0x3000, 0x3004)]).toEqual([1, 2, 3, 4]);
    expect(m.stack().some(e => e.ret?.by === 'start')).toBe(true);
    // on to the KERNAL's CHROUT: no instruction of the program's, the JSR that called it is where it is in the program
    expect(m.runUntil(x => x.cpu.pc === 0xffd2, 10000)).toBe('stopped');
    expect(reasmCallSite(p, m)).toEqual({ at: 0x0818, by: 'jsr' });
    // and back in BASIC after its RTS: the letter is on the screen
    expect(m.runFor(FRAME_CYCLES * 4, null)).toBe('more');
    expect([...m.m.ram.subarray(0x0400, 0x0800)]).toContain(0x01);
  });

  it('a BASIC line whose SYS is an expression with π starts where BASIC itself works it out', () => {
    // Reflex's Mathematica, side A: 20 SYS (π*π/(π^π))*π*π*π*π*π*π*π*π-π*π*π*π*π, which is 2262.34: into a row of NOPs
    const P = 0xff, MUL = 0xac, DIV = 0xad, POW = 0xae, MINUS = 0xab;
    const line = [0x9e, 0x20, 0x28, P, MUL, P, DIV, 0x28, P, POW, P, 0x29, 0x29, ...Array(8).fill([MUL, P]).flat(), MINUS, P, ...Array(4).fill([MUL, P]).flat()];
    const bytes = new Uint8Array(0x0910 - 0x0801);
    bytes.set([(0x0801 + 4 + line.length + 1) & 0xff, 0x08, 20, 0, ...line, 0, 0, 0]);
    bytes.fill(0xea, 0x0880 - 0x0801, 0x0900 - 0x0801);
    bytes.set([0xee, 0x20, 0xd0, 0x4c, 0x00, 0x09], 0x0900 - 0x0801);
    const p = ok(programOf([{ name: 'pi.prg', load: 0x0801, bytes }]));
    expect([p.start, p.entry]).toEqual(['run', 2262]);
    const m = reasmC64(p, { roms: roms! });
    // (BASIC's own number for the SYS is in $14-$15)
    expect([m.typed, m.cpu.pc, m.peek(0x14) | (m.peek(0x15) << 8)]).toEqual(['RUN', 2262, 2262]);
  });

  it('started with SYS where it is asked to, $01 as the project keeps it with the program start', () => {
    const here = reasmC64(ok(programOf([COUNT], {}, { from: 0x081d })), { roms: roms! });
    expect(here.typed).toBe('SYS2077');
    expect(here.cpu.pc).toBe(0x081d);
    const set = reasmC64(ok(programOf([COUNT], { entryPoint: 0x080d, entryPort: 0x35 })), { roms: roms! });
    expect(set.typed).toBe('SYS2061');
    expect(set.cpu.pc).toBe(0x080d);
    expect(set.m.port & 7).toBe(5);
    // (RAM where the KERNAL was: no ROM is read there now)
    set.m.ram[0xffd2] = 0x60;
    expect(set.peek(0xffd2)).toBe(0x60);
  });

  it('a file over the KERNAL\'s vectors and the screen is put there when the SYS has got to its start', () => {
    // an unpacked game as Sindri saves it: all of memory from $0326 up, its own bytes where CHROUT's vector is, started
    // in the middle (Double Dragon, $0326-$ffef from $81d0). Put there before SYS was typed, the first character the
    // KERNAL printed went through the vector into the game's bytes, and the SYS never got to the start
    const bytes = new Uint8Array(0x10000 - 0x0326).fill(0x02);
    bytes.set([0xee, 0x20, 0xd0, 0x4c, 0xd0, 0x81], 0x81d0 - 0x0326);
    const game: FileInput = { name: 'game.prg', load: 0x0326, bytes };
    const m = reasmC64(ok(programOf([game], { entryPoint: 0x81d0 })), { roms: roms! });
    expect(m.typed).toBe('SYS33232');
    expect(m.cpu.pc).toBe(0x81d0);
    // its bytes are all there: the vectors, the screen the line was typed on, the RAM under the ROMs
    for (const a of [0x0326, 0x0333, 0x0400, 0x07e7, 0x0801, 0xa000, 0xd020, 0xe000, 0xffff]) expect([a, m.m.ram[a]]).toEqual([a, 0x02]);
    // and it runs from there
    const border = m.m.vic.regs[0x20] & 15;
    m.step();
    expect(m.cpu.pc).toBe(0x81d3);
    expect(m.m.vic.regs[0x20] & 15).toBe((border + 1) & 15);
  });

  it('goes on from a snapshot\'s machine, at its PC or where it is asked to', () => {
    const vsf = new Uint8Array(readFileSync(fileURLToPath(new URL('../../../fixtures/vsf/raster-demo.vsf', import.meta.url))));
    const f = openC64File('raster-demo.vsf', vsf);
    const A = analyze(createProject({ name: 'snap', files: [f] }));
    const p = ok(reasmDebugProgram(A, {}));
    expect(p.start).toBe('snapshot');
    expect(p.entry).toBe(p.resume!.cpu.pc);
    expect(reasmStartText(A, {}, null).text).toBe(`Mimir's C64 goes on from the snapshot as it was taken, at $${p.entry.toString(16).padStart(4, '0')}`);
    const m = reasmC64(p, { roms: roms! });
    expect(m.typed).toBe('');
    expect(m.cpu.pc).toBe(p.entry);
    expect(m.cpu.s).toBe(p.resume!.cpu.s);
    expect(m.instructions).toBe(0);
    expect(m.runFor(FRAME_CYCLES * 2, null)).toBe('more');
    expect(m.drawn).toBeGreaterThanOrEqual(1);
    // from another instruction of its RAM: the same machine, its PC there
    const at = A.insLen.findIndex((n, a) => n > 0 && a >= 0x0800 && a !== p.entry);
    const q = ok(reasmDebugProgram(A, {}, { from: at }));
    expect(q).toMatchObject({ start: 'snapshot', entry: at });
    expect(reasmC64(q, { roms: roms! }).cpu.pc).toBe(at);
  });
});

describe('memory whose access stops the debugger', () => {
  /** a memory with these bytes at $1000, and the rest zeros but for what `put` sets */
  const peekOf = (code: number[], put: Record<number, number> = {}) => (a: number) => (a >= 0x1000 && a < 0x1000 + code.length ? code[a - 0x1000] : put[a] ?? 0);
  const cpu = (x = 0, y = 0) => ({ pc: 0x1000, x, y });

  it('says what the next instruction reads or writes, by its addressing mode and the registers', () => {
    // sta $d020 / lda $fb / inc $0821
    expect(nextAccess(peekOf([0x8d, 0x20, 0xd0]), cpu())).toEqual({ addr: 0xd020, how: 'write' });
    expect(nextAccess(peekOf([0xa5, 0xfb]), cpu())).toEqual({ addr: 0xfb, how: 'read' });
    expect(nextAccess(peekOf([0xee, 0x21, 0x08]), cpu())).toEqual({ addr: 0x0821, how: 'rmw' });
    // sta $0400,x / lda $0400,y / stx $f0,y / lda $f0,x (the zero page wraps)
    expect(nextAccess(peekOf([0x9d, 0x00, 0x04]), cpu(5))).toEqual({ addr: 0x0405, how: 'write' });
    expect(nextAccess(peekOf([0xb9, 0x00, 0x04]), cpu(0, 0x28))).toEqual({ addr: 0x0428, how: 'read' });
    expect(nextAccess(peekOf([0x96, 0xf0]), cpu(0, 0x20))).toEqual({ addr: 0x10, how: 'write' });
    expect(nextAccess(peekOf([0xb5, 0xf0]), cpu(0x11))).toEqual({ addr: 0x01, how: 'read' });
    // sta ($fb),y / lda ($f0,x): through the pointer as it is now
    expect(nextAccess(peekOf([0x91, 0xfb], { 0xfb: 0x00, 0xfc: 0x60 }), cpu(0, 3))).toEqual({ addr: 0x6003, how: 'write' });
    expect(nextAccess(peekOf([0xa1, 0xf0], { 0xf4: 0x34, 0xf5: 0x12 }), cpu(4))).toEqual({ addr: 0x1234, how: 'read' });
    // nothing of memory: lda #, inx, bne, jmp, jsr, asl a, pha
    for (const code of [[0xa9, 1], [0xe8], [0xd0, 2], [0x4c, 0, 0x20], [0x20, 0, 0x20], [0x0a], [0x48]]) {
      expect(nextAccess(peekOf(code), cpu())).toBeNull();
      expect(accessOf(peekOf(code), cpu())).toBe(-1);
    }
  });

  it('stops on a write, or on any access, of the bytes of its ranges', () => {
    expect(accessMask([])).toBeNull();
    const mask = accessMask([{ start: 0x0400, end: 0x0410, on: 'write' }, { start: 0xfb, end: 0xfd, on: 'access' }])!;
    const hit = (code: number[], x = 0, put: Record<number, number> = {}) => accessStops(mask, accessOf(peekOf(code, put), cpu(x)));
    expect(hit([0x9d, 0x00, 0x04], 0x0f)).toBe(true);
    expect(hit([0x9d, 0x00, 0x04], 0x10)).toBe(false);
    // a read of a range that stops on writes does not stop; a read-modify-write does
    expect(hit([0xbd, 0x00, 0x04], 1)).toBe(false);
    expect(hit([0xee, 0x00, 0x04])).toBe(true);
    expect(hit([0xa5, 0xfb])).toBe(true);
    expect(hit([0x85, 0xfc])).toBe(true);
    expect(hit([0xa5, 0xfd])).toBe(false);
    expect(hit([0xe8])).toBe(false);
    expect(ACCESS_WRITE >> 16).toBe(1);
    expect(ACCESS_READ >> 16).toBe(2);
  });

  it('are switched by range: put in, changed, taken away', () => {
    const one = toggleAccessStop([], { start: 0x0900, end: 0x0a00 }, 'write');
    expect(one).toEqual([{ start: 0x0900, end: 0x0a00, on: 'write' }]);
    const two = toggleAccessStop(one, { start: 0x00fb, end: 0x00fc }, 'access');
    expect(two.map(s => s.start)).toEqual([0xfb, 0x0900]);
    // the same range with the other kind is changed, with the same kind it goes
    expect(toggleAccessStop(two, { start: 0x0900, end: 0x0a00 }, 'access')).toContainEqual({ start: 0x0900, end: 0x0a00, on: 'access' });
    expect(toggleAccessStop(two, { start: 0x0900, end: 0x0a00 }, 'write')).toEqual([{ start: 0xfb, end: 0xfc, on: 'access' }]);
  });

  it('stop a run before the instruction that writes: the program\'s store into $c000, each round of its loop', () => {
    const p = ok(programOf([COUNT]));
    const m = reasmMachine(p), mask = accessMask([{ start: 0xc000, end: 0xc001, on: 'write' }])!;
    const stop = (x: { cpu: { pc: number; x: number; y: number } }) => accessStops(mask, accessOf(a => m.peek(a), x.cpu));
    expect(m.runUntil(stop, 1000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0x081d);
    expect(m.cpu.x).toBe(1);
    expect(m.peek(0xc000)).toBe(0);
    expect(m.runUntil(stop, 1000)).toBe('stopped');
    expect(m.cpu.x).toBe(2);
    expect(m.peek(0xc000)).toBe(1);
  });

  it('are kept in the project file', () => {
    const project = { ...createProject({ name: 'p', files: [COUNT] }), accessStops: [{ start: 0xc000, end: 0xc001, on: 'write' as const }] };
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(project)))).accessStops).toEqual(project.accessStops);
    expect(serializeProject(createProject({ name: 'p', files: [COUNT] }))).not.toHaveProperty('accessStops');
  });
});

describe('what a run shows that the analysis did not find', () => {
  /** code the listing has as data (marked so), a block copied to $c000 and run there, and code made at $c100 */
  const src = `${STUB}.pc = $080d
start:  jsr hidden
        ldx #9
copy:   lda block,x
        sta $c000,x
        dex
        bpl copy
        jsr $c000
        ldx #7
        lda #$ea
make:   sta $c100,x
        dex
        bpl make
        lda #$60
        sta $c108
        jsr $c100
        rts
hidden: inc $c200
        rts
block:  inc $c201
        inc $c202
        inc $c203
        rts
`;
  const prg = fromSource('run.prg', src);
  const at = (hex: number[]) => { for (let i = 0; i + hex.length <= prg.bytes.length; i++) if (hex.every((b, k) => prg.bytes[i + k] === b)) return prg.load + i; throw new Error('not found'); };
  const hidden = at([0xee, 0x00, 0xc2, 0x60]), block = at([0xee, 0x01, 0xc2]);
  const projectOf = (more: Partial<ReturnType<typeof createProject>> = {}) => ({ ...createProject({ name: 'run', files: [prg] }), overrides: [{ start: hidden, end: hidden + 4, type: 'data' as const }], ...more });
  const run = (project: ReturnType<typeof projectOf>) => {
    const A = analyze(project), p = ok(reasmDebugProgram(A, {}));
    const m = reasmMachine(p);
    expect(m.runUntil(null, 10000)).toBe('ended');
    expect(m.end).toBe('rts');
    return { A, p, m, mem: asmMachineMemory(m) };
  };

  it('code the listing has as data, code the program copied elsewhere, and code it made', () => {
    const { A, p, m, mem } = run(projectOf());
    expect(A.insLen[hidden]).toBe(0);
    expect(reasmRunFindings(p, m.cover!, mem, A)).toEqual([
      { kind: 'code', start: hidden, end: hidden + 4, type: 'data' },
      { kind: 'copied', start: 0xc000, end: 0xc00a, from: block },
      { kind: 'written', start: 0xc100, end: 0xc109, over: false },
    ]);
  });

  it('an instruction that reaches past its block into no block: its bytes there are no finding (no throw)', () => {
    const { A, p, m, mem } = run(projectOf());
    // the data block ends in the middle of the INC (an analysis from before the run, or one with a gap)
    const blocks = A.blocks.map(b => (b.start === hidden ? { ...b, end: hidden + 2 } : b)).filter(b => !(b.start > hidden && b.start < hidden + 4));
    expect(findBlock(blocks, hidden + 2)).toBeNull();
    expect(reasmRunFindings(p, m.cover!, mem, { ...A, blocks })[0]).toEqual({ kind: 'code', start: hidden, end: hidden + 2, type: 'data' });
  });

  it('are gone once the listing has them: the data marked as code, the block relocated to where it runs', () => {
    const { p, m, mem } = run(projectOf());
    const marked = analyze(projectOf({ overrides: [] }));
    expect(marked.insLen[hidden]).toBeGreaterThan(0);
    expect(reasmRunFindings(p, m.cover!, mem, marked).map(f => f.kind)).toEqual(['copied', 'written']);
    const relocated = analyze(projectOf({ overrides: [], relocs: [{ start: block, end: block + 10, to: 0xc000 }] }));
    expect(relocated.relocs).toHaveLength(1);
    expect(reasmRunFindings(p, m.cover!, mem, relocated).map(f => f.kind)).toEqual(['written']);
  });

  it('nothing in a run of code the listing has', () => {
    const A = analyze(createProject({ name: 'p', files: [COUNT] })), p = ok(reasmDebugProgram(A, {}));
    const m = reasmMachine(p);
    m.runUntil(null, 1000);
    expect(m.cover![0x080d]).toBe(0x1a2);
    expect(m.cover![0x080e]).toBe(0);
    expect(reasmRunFindings(p, m.cover!, asmMachineMemory(m), A)).toEqual([]);
  });
});

describe.skipIf(!roms)('what a run in the whole C64 shows', () => {
  it('counts what ran in RAM from the program\'s first instruction, not the ROMs', () => {
    const A = analyze(createProject({ name: 'p', files: [COUNT] })), p = ok(reasmDebugProgram(A, {}));
    const m = reasmC64(p, { roms: roms! });
    expect(m.cover!.some(x => x !== 0)).toBe(false);
    expect(m.runFor(FRAME_CYCLES * 4, null)).toBe('more');
    expect(m.cover![0x080d]).toBe(0x1a2);
    expect(m.cover![0x0818]).toBe(0x120);
    // the KERNAL's CHROUT ran in ROM: not counted, and no finding
    expect(m.cover![0xffd2]).toBe(0);
    expect(reasmRunFindings(p, m.cover!, m.m.ram, A)).toEqual([]);
  });
});

describe('the trace of a run, and the machine changed by hand', () => {
  it('keeps the last instructions with their registers, the newest in the oldest\'s place', () => {
    const t = new RunTrace(3);
    expect(t.last()).toEqual([]);
    for (let i = 0; i < 5; i++) { if (i === 4) t.mark(1); t.add(0x1000 + i, 0xea, i, 0, { a: i, x: 0, y: 0, s: 0xff, p: 0x20 }); }
    expect(t.count).toBe(5);
    expect(t.length).toBe(3);
    expect(t.last().map(e => [e.n, e.pc, e.a, e.irq])).toEqual([[3, 0x1002, 2, 0], [4, 0x1003, 3, 0], [5, 0x1004, 4, 1]]);
    expect(t.last(1)).toEqual([{ n: 5, pc: 0x1004, op: 0xea, b1: 4, b2: 0, a: 4, x: 0, y: 0, s: 0xff, p: 0x20, irq: 1 }]);
  });

  it('a run in Mimir\'s 6510 is traced: each instruction as it was, the registers before it', () => {
    const m = reasmMachine(ok(programOf([COUNT])));
    for (let i = 0; i < 4; i++) m.step();
    expect(m.trace!.last().map(e => [e.pc, e.op, e.b1, e.b2, e.x])).toEqual([
      [0x080d, 0xa2, 0x00, 0x20, 0], [0x080f, 0x20, 0x1c, 0x08, 0], [0x081c, 0xe8, 0x8e, 0x00, 0], [0x081d, 0x8e, 0x00, 0xc0, 1],
    ]);
  });

  it('memory written by hand is what the run goes on with: a byte, and the program\'s own code', () => {
    const m = reasmMachine(ok(programOf([COUNT])));
    m.poke(0xc000, 0x7f);
    expect(m.peek(0xc000)).toBe(0x7f);
    // cpx #3 made cpx #5: the loop counts to 5
    m.poke(0x0813, 5);
    expect(m.peek(0x0813)).toBe(5);
    expect(m.runUntil(null, 1000)).toBe('ended');
    expect(m.peek(0xc000)).toBe(5);
  });

  it.skipIf(!roms)('in the whole C64 a write goes where the CPU writes (a hardware register), and the trace says where an interrupt was taken', () => {
    const m = reasmC64(ok(programOf([COUNT])), { roms: roms! });
    expect(m.trace!.count).toBe(0);
    m.poke(0xd020, 0x01);
    expect(m.m.vic.regs[0x20] & 0x0f).toBe(1);
    m.poke(0xc000, 0x55);
    expect(m.m.ram[0xc000]).toBe(0x55);
    // back at READY the KERNAL's interrupt is taken every frame: the first instruction of its routine is marked
    expect(m.runFor(FRAME_CYCLES * 3, () => m.trace!.last(1)[0].irq === 1)).toBe('stopped');
    expect(m.trace!.last(1)[0].pc).toBe(0xff48);
    expect(m.runFor(FRAME_CYCLES, null)).toBe('more');
    expect(m.trace!.last()).toHaveLength(1024);
    expect(m.trace!.count).toBeGreaterThan(1024);
  });
});

describe('code the program wrote: the run stopped where it jumps into it', () => {
  /** ten bytes copied to $c000 and called, an RTS made at $c100 and jumped to; and an opcode changed that it runs into */
  const prg = fromSource('hand.prg', `${STUB}.pc = $080d
start:  lda #$e8
        sta here
here:   nop
        ldx #9
copy:   lda block,x
        sta $c000,x
        dex
        bpl copy
        jsr $c000
        lda #$60
        sta $c100
        jmp $c100
block:  inc $c201
        inc $c202
        inc $c203
        rts
`);
  const program = () => ok(programOf([prg]));

  it('in Mimir\'s 6510: at the copied code, then at the code made after it; not where it only runs into a changed opcode', () => {
    const m = reasmMachine(program());
    const stop = () => entersWritten(m);
    expect(m.runUntil(stop, 1000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0xc000);
    expect(m.peek(m.at)).toBe(0x20);
    // what it wrote around there, and that it wrote none of its own code but the opcode
    expect(writtenAround(a => m.wroteAt(a), 0xc000)).toEqual({ start: 0xc000, end: 0xc00a });
    expect(writtenAround(a => m.wroteAt(a), 0x0900)).toBeNull();
    expect(m.wroteAt(0x0812)).toBe(true);
    expect(m.wroteAt(0x080d)).toBe(false);
    // known now: on to the next hand-over, the RTS it made
    m.markWrites();
    expect(m.freshAt(0xc000)).toBe(false);
    expect(m.runUntil(stop, 1000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0xc100);
    m.markWrites();
    expect(m.runUntil(stop, 1000)).toBe('ended');
  });

  it('bridges small gaps in what was written, not large ones', () => {
    const w = new Uint8Array(0x10000);
    w.fill(1, 0x1000, 0x1010); w.fill(1, 0x1013, 0x1020); w.fill(1, 0x1030, 0x1040);
    expect(writtenAround(a => !!w[a], 0x1005)).toEqual({ start: 0x1000, end: 0x1020 });
    expect(writtenAround(a => !!w[a], 0x1035)).toEqual({ start: 0x1030, end: 0x1040 });
    expect(writtenAround(a => !!w[a], 0x1005, 16)).toEqual({ start: 0x1000, end: 0x1040 });
  });

  it.skipIf(!roms)('in the whole C64: the same hand-over, from Sindri\'s own count of what was written', () => {
    const m = reasmC64(program(), { roms: roms! });
    expect(m.wroteAt(0x080d)).toBe(false);
    expect(m.wroteAt(0x0400)).toBe(false);
    expect(m.runUntil(() => entersWritten(m), 100000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0xc000);
    expect(writtenAround(a => m.wroteAt(a), 0xc000)).toEqual({ start: 0xc000, end: 0xc00a });
    m.markWrites();
    expect(m.runUntil(() => entersWritten(m), 100000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0xc100);
  });
});

describe('where a run\'s time goes, by the listing\'s routines and instructions', () => {
  it('in Mimir\'s 6510: the routine called three times, each instruction a line of its own', () => {
    const p = ok(programOf([COUNT]));
    const m = reasmMachine(p);
    expect(m.runUntil(null, 1000)).toBe('ended');
    const s = reasmProfile(p, m.profile!, new Map([[0x080d, 'start'], [0x081c, 'bump']]));
    expect(s.total).toBe(m.cycles);
    // bump: inx 2 + stx 4 + rts 6, three times; the JSRs to it counted
    const bump = s.routines.find(r => r.name === 'bump')!;
    expect(bump).toMatchObject({ addr: 0x081c, cycles: 36, runs: 9, calls: 3, file: PROFILE_LISTING, line: profileLineOf(0x081c) });
    expect(s.routines.map(r => r.name).sort()).toEqual(['bump', 'start']);
    // an instruction is a line: its number is its address, and back
    const stx = s.lines.find(l => profileAddrOf(l.line) === 0x081d)!;
    expect(stx).toMatchObject({ file: PROFILE_LISTING, cycles: 12, runs: 3 });
    expect(s.lines.every(l => l.file === PROFILE_LISTING && p.check.written[profileAddrOf(l.line)])).toBe(true);
    // the program's own share and the rest add up
    expect(s.own + s.kernal + s.basic + s.other).toBe(s.total);
    // with no routine named, all of it is one, from the first instruction that ran
    const one = reasmProfile(p, m.profile!, new Map());
    expect(one.routines).toHaveLength(1);
    expect(one.routines[0]).toMatchObject({ addr: 0x080d, name: null });
  });

  it.skipIf(!roms)('in the whole C64: the program\'s share beside the ROMs\', and the raster time of the KERNAL\'s interrupt', () => {
    const p = ok(programOf([COUNT]));
    const m = reasmC64(p, { roms: roms! });
    expect(m.runFor(FRAME_CYCLES * 8, null)).toBe('more');
    const s = reasmProfile(p, m.profile, new Map([[0x080d, 'start']]));
    expect(s.own).toBeGreaterThan(0);
    expect(s.kernal).toBeGreaterThan(s.own);
    expect(s.routines[0].name).toBe('start');
    const r = m.rasterTime();
    expect(r.routines).toHaveLength(1);
    expect(r.routines[0].own).toBe(false);
  });
});

describe.skipIf(!roms)('a joystick and a tape in the whole C64', () => {
  /** reads both joystick ports for ever: port 2 ($dc00) into $c000, port 1 ($dc01) into $c001 */
  const joy = fromSource('joy.prg', `${STUB}.pc = $080d
start:  sei
loop:   lda $dc00
        and #$1f
        sta $c000
        lda $dc01
        and #$1f
        sta $c001
        jmp loop
`);

  it('the switches held are read low at the CIA: port 2 at $dc00, port 1 at $dc01', () => {
    const m = reasmC64(ok(programOf([joy])), { roms: roms! });
    const read = () => { m.runUntil(null, 200); return [m.m.ram[0xc000], m.m.ram[0xc001]]; };
    expect(read()).toEqual([0x1f, 0x1f]);
    // up and fire in port 2
    m.setJoy(2, 1 | 16);
    expect(read()).toEqual([0x0e, 0x1f]);
    // right in port 1 too, then all let go
    m.setJoy(1, 8);
    expect(read()).toEqual([0x0e, 0x17]);
    m.setJoy(1, 0); m.setJoy(2, 0);
    expect(read()).toEqual([0x1f, 0x1f]);
  });

  it('a tape is in the datasette with PLAY down, wound to where it is to go on, and runs when the program starts the motor', () => {
    const tap = new Uint8Array(readFileSync(fileURLToPath(new URL('../../../fixtures/tap/loader-start-demo.tap', import.meta.url))));
    const p = ok(programOf([joy]));
    const none = reasmC64(p, { roms: roms! });
    expect(none.tapeAt).toBeNull();
    // (the cassette's sense line at bit 4 of $01: high with no button down)
    expect(none.peek(1) & 0x10).toBe(0x10);
    const m = reasmC64(p, { roms: roms!, tape: { tap, at: 100 } });
    expect(m.tapeAt).toMatchObject({ pos: 100, motor: false });
    expect(m.tapeAt!.length).toBeGreaterThan(1000);
    expect(m.peek(1) & 0x10).toBe(0);
    // the motor on (bit 5 of $01 low): the tape runs with the C64's time
    m.poke(1, m.peek(1) & ~0x20);
    expect(m.tapeAt!.motor).toBe(true);
    m.runFor(FRAME_CYCLES, null);
    expect(m.tapeAt!.pos).toBeGreaterThan(100);
    // and stops with it
    m.poke(1, m.peek(1) | 0x20);
    const at = m.tapeAt!.pos;
    m.runFor(FRAME_CYCLES, null);
    expect(m.tapeAt).toMatchObject({ pos: at, motor: false });
  });
});
