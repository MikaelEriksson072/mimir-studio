/* A cartridge attached to Mimir's C64 beside the program (spec 13.2h): the whole C64 powered on with it in its
 * expansion port and the program in memory, started from the cartridge's reset. */
import { describe, expect, it } from 'vitest';
import { analyze, attachCart, attachedCartFor, AsmC64, createProject, makeCrt, NOWHERE, openCartridge, reasmC64, reasmDebugProgram, reasmMachine, reasmStartText, type ReasmDebugProgram } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

/** a chip's 8 KB: the code from $8000, $ff after it */
const chip = (src: string): Uint8Array => { const b = new Uint8Array(0x2000).fill(0xff); b.set(fromSource('chip.prg', src).bytes); return b; };

/** the program: a BASIC line with SYS 2061, which counts the border's colour */
const GAME = fromSource('game.prg', `.pc = $0801
        .byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00
start:  inc $d020
        jmp start
`);
/** a routine high in memory, for a cartridge to hand over to */
const HIGH = fromSource('high.prg', `.pc = $c000
loop:   inc $0400
        jmp loop
`);

/** a plain 8 KB cartridge the KERNAL starts (CBM80): it sets the border and goes on at $c000 */
const PLAIN = makeCrt({ name: 'PLAIN', hw: 0, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
        lda #$05
        sta $d020
        jmp $c000
`) }] });
/** an 8 KB cartridge with no CBM80: the KERNAL does not start it, the C64 comes up at READY with it in the port */
const SILENT = makeCrt({ name: 'SILENT', hw: 0, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: chip(`.pc = $8000
        .byte 1, 2, 3, 4, 5, 6, 7, 8, 9
`) }] });
/** an Action Replay: bank 0 starts (CBM80) and goes on at $c000; its NMI routine (at $e300 in Ultimax mode) ends
 *  the freeze */
const freezer = (): Uint8Array => {
  const b0 = chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
        jmp $c000
`);
  b0.set(fromSource('nmi.prg', `.pc = $e300
        lda #$40
        sta $de00
`).bytes, 0x300);
  b0.set([0x00, 0xe3], 0x1ffa);
  return makeCrt({ name: 'FREEZER', hw: 1, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(bank => ({ bank, load: 0x8000, bytes: bank ? new Uint8Array(0x2000).fill(0xea) : b0 })) });
};

const project = (...files: ReturnType<typeof fromSource>[]) => { const p = createProject({ files }); return { p, A: analyze(p) }; };
const ok = (r: ReasmDebugProgram | { problem: string }): ReasmDebugProgram => { if ('problem' in r) throw new Error(r.problem); return r; };

describe('a cartridge image read for the C64\'s port', () => {
  it('says what it is', () => {
    const c = attachCart(freezer(), 'ar.crt');
    expect([c.file, c.title, c.hw, c.freezer, c.text]).toEqual(['ar.crt', 'FREEZER', 1, true, `${c.kind} (ar.crt)`]);
    expect(c.kind).toMatch(/^Action Replay/);
    expect(c.image.chips.map(x => [x.bank, x.load, x.bytes.length])).toEqual([[0, 0x8000, 0x2000], [1, 0x8000, 0x2000], [2, 0x8000, 0x2000], [3, 0x8000, 0x2000]]);
    const plain = attachCart(PLAIN, 'plain.crt');
    expect([plain.freezer, plain.repaired]).toEqual([false, undefined]);
  });

  it('refuses what is no cartridge of the C64\'s, and a kind Mimir\'s C64 does not have', () => {
    expect(() => attachCart(GAME.bytes, 'game.prg')).toThrow(/game\.prg is not a cartridge image/);
    // (Epyx Fastload: its ROM comes and goes with a capacitor, which Sindri's cartridge does not have)
    const epyx = makeCrt({ hw: 10, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: new Uint8Array(0x2000) }] });
    expect(() => attachCart(epyx, 'epyx.crt')).toThrow(/epyx\.crt is a cartridge of a kind Mimir's C64 does not have \(.+\): it cannot be attached/);
  });

  it('is put right when it is cut short as a cartridge project\'s is', () => {
    // an 8 KB ROM under a header that says 16 KB (repairCrt)
    const whole = makeCrt({ hw: 0, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: new Uint8Array(0x4000).fill(0xea) }] });
    const c = attachCart(whole.slice(0, whole.length - 0x2000), 'short.crt');
    expect(c.repaired).toBeTruthy();
    expect(c.image.chips[0].bytes.length).toBe(0x2000);
  });
});

describe('a program for the debugger with a cartridge attached', () => {
  it('starts from the C64\'s reset with the cartridge in the port and its files in memory', () => {
    const { A, p: proj } = project(GAME), cart = attachCart(PLAIN, 'plain.crt');
    const p = ok(reasmDebugProgram(A, proj, { attach: cart }));
    expect([p.start, p.entry, p.entryFrom, p.load, p.resume, p.port, p.io]).toEqual(['reset', 0x080d, 'label', null, null, null, null]);
    expect(p.cart!.attached).toBe(cart.text);
    expect(p.cart!.image).toBe(cart.image);
    expect(p.cart!.bases.size).toBe(0);
    expect(p.files.map(f => f.load)).toEqual([0x0801]);
    // (the program's own bytes are RAM's)
    expect([p.cart!.ram![0x080d], p.cart!.ram![0x8000]]).toEqual([1, 0]);
    // without one it is started as before
    expect(ok(reasmDebugProgram(A, proj, { attach: null })).start).toBe('run');
    expect(reasmStartText(A, proj, null, cart).text).toBe(`Mimir's C64 is switched on with ${cart.text} attached and the program in memory, and starts from the cartridge's reset: nothing is typed`);
    expect(reasmStartText(A, proj, null).text).toMatch(/types RUN at READY/);
  });

  it('is not started at an address, and a BASIC program with no SYS can be there', () => {
    const { A, p: proj } = project(GAME), cart = attachCart(PLAIN, 'plain.crt');
    const r = reasmDebugProgram(A, proj, { attach: cart, from: 0x080d });
    expect('problem' in r && r.problem).toMatch(/is attached to Mimir's C64, which starts from the cartridge's reset, not at an address: detach it/);
    const basic = project(fromSource('basic.prg', `.pc = $0801
        .byte $07, $08, $0a, $00, $99, $00, $00, $00
`));
    expect('problem' in reasmDebugProgram(basic.A, basic.p)).toBe(true);
    expect(ok(reasmDebugProgram(basic.A, basic.p, { attach: cart })).entry).toBe(0x0801);
  });

  it('leaves a cartridge project its own cartridge', () => {
    const { cart, files } = openCartridge('own.crt', PLAIN);
    const p0 = createProject({ files, cart }), A = analyze(p0);
    const p = ok(reasmDebugProgram(A, { cart }, { attach: attachCart(freezer(), 'ar.crt') }));
    expect([p.cart!.attached ?? null, p.cart!.image.hw, p.cart!.bases.size]).toEqual([null, 0, 1]);
  });

  it('runs in the whole C64 only', () => {
    const { A, p: proj } = project(GAME);
    expect(() => reasmMachine(ok(reasmDebugProgram(A, proj, { attach: attachCart(PLAIN, 'plain.crt') })))).toThrow(/A cartridge runs in the whole C64/);
  });
});

describe.skipIf(!roms)('the whole C64 with a cartridge attached', () => {
  it('stands at the cartridge\'s first instruction, the program in memory, and the cartridge\'s ROM is not the listing\'s', () => {
    const { A, p: proj } = project(GAME, HIGH), cart = attachCart(PLAIN, 'plain.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cpu.pc, m.typed, m.attached, m.atReady, m.canFreeze]).toEqual([0x8009, '', cart.text, false, false]);
    expect(m.here()).toBe(NOWHERE + 0x8009);
    // the files where they load, as they are
    expect([...m.m.ram.subarray(0x0801, 0x0806)]).toEqual([0x0b, 0x08, 0x0a, 0x00, 0x9e]);
    expect(m.m.ram[0xc000]).toBe(0xee);
    // sei, lda, sta $d020, jmp $c000: the cartridge hands over to the program's own code in RAM
    for (let i = 0; i < 4; i++) m.step();
    expect([m.cpu.pc, m.here(), m.text().border]).toEqual([0xc000, 0xc000, 5]);
    m.step();
    // what ran in the cartridge is not kept as the program's; what ran in RAM is
    expect([m.cover![0x8009], m.cover![0xc000]]).toEqual([0, 0x1ee]);
    expect(m.end).toBeNull();
  });

  it('a freezer\'s button takes the machine from the program', () => {
    const { A, p: proj } = project(GAME, HIGH), cart = attachCart(freezer(), 'ar.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cpu.pc, m.canFreeze]).toEqual([0x8009, true]);
    m.runUntil(x => x.cpu.pc === 0xc000, 100);
    m.runUntil(null, 20);
    expect(m.m.ram[0x0400]).toBeGreaterThan(0);
    expect(m.freeze()).toBe(true);
    m.step();
    // (its NMI routine, in the cartridge's ROM in Ultimax mode: no place of the listing's)
    expect([m.cpu.pc, m.here(), m.cart!.frozen]).toEqual([0xe300, NOWHERE + 0xe300, true]);
    m.step(); m.step();
    expect([m.cart!.frozen, m.canFreeze]).toEqual([false, true]);
  });

  it('one that leaves the start to the C64 stands at READY, the program still in memory', () => {
    const { A, p: proj } = project(HIGH), cart = attachCart(SILENT, 'silent.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.atReady, m.cpu.pc, m.attached]).toEqual([true, 0xe5cd, cart.text]);
    expect(m.m.ram[0xc000]).toBe(0xee);
    // (READY. on the screen, in screen codes)
    const screen = m.m.ram.subarray(0x0400, 0x07e8), ready = [0x12, 0x05, 0x01, 0x04, 0x19, 0x2e];
    expect(screen.some((_, i) => ready.every((v, k) => screen[i + k] === v))).toBe(true);
  });

  it('is the Assembler\'s run\'s too: its program in memory, the cartridge started', () => {
    const { A, p: proj } = project(HIGH), cart = attachCart(PLAIN, 'plain.crt');
    const p = ok(reasmDebugProgram(A, proj));
    // (an Assembler's check has the PRG: put where it loads before the reset)
    const prg = new Uint8Array(HIGH.bytes.length + 2); prg[0] = 0x00; prg[1] = 0xc0; prg.set(HIGH.bytes, 2);
    const m = new AsmC64({ ...p, asm: { prg, written: p.asm.written } }, { roms: roms!, cart: attachedCartFor(cart, p.asm.written) });
    expect([m.cpu.pc, m.attached, m.m.ram[0xc000]]).toEqual([0x8009, cart.text, 0xee]);
  });
});
