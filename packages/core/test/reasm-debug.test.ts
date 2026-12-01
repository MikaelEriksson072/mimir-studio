/* The re-assembler's debugger (spec 13.2c): the project's program run in Mimir's 6510 and in the whole C64. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze, asmLoopAt, asmLoopLeft, createProject, openC64File, reasmC64, reasmCallSite, reasmDebugProgram, reasmMachine, FRAME_CYCLES, type FileInput, type ReasmDebugProgram } from '../src';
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
    expect(programOf([COUNT], { cart: { name: 'x.crt', crt: new Uint8Array(0) } })).toEqual({ problem: expect.stringContaining('cartridge') });
    const basic = fromSource('basic.prg', '.pc = $0801\n.byte $0b, $08, $0a, $00, $99, $22, $48, $49, $22, $00, $00, $00\n');
    expect(programOf([basic])).toEqual({ problem: expect.stringContaining('BASIC with no SYS') });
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

  it('goes on from a snapshot\'s machine, at its PC or where it is asked to', () => {
    const vsf = new Uint8Array(readFileSync(fileURLToPath(new URL('../../../fixtures/vsf/raster-demo.vsf', import.meta.url))));
    const f = openC64File('raster-demo.vsf', vsf);
    const A = analyze(createProject({ name: 'snap', files: [f] }));
    const p = ok(reasmDebugProgram(A, {}));
    expect(p.start).toBe('snapshot');
    expect(p.entry).toBe(p.resume!.cpu.pc);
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
