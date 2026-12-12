/* A cartridge attached to Mimir's C64 beside the program (spec 13.2h): the whole C64 powered on with it in its
 * expansion port and taken to READY, past the cartridge's start menu, where the program is started; or, with the
 * start left to the cartridge, the program in memory and the C64 started from the cartridge's reset. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyze, attachCart, attachedCartFor, AsmC64, C64_KEYS, createProject, makeCrt, NOWHERE, openCartridge, reasmC64, reasmDebugProgram, reasmMachine, reasmStartText, type ReasmDebugProgram } from '../src';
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

/** an Action Replay with a start menu: it waits for F3 (the keyboard's column 0, row 5), then switches itself off
 *  ($DE00: EXROM high, the register off) from RAM and resets the C64, as the real one's Normal reset; its NMI routine as the freezer's */
const menu = (): Uint8Array => {
  const b0 = chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
        lda #$ff
        sta $dc02
        lda #$00
        sta $dc03
        ldx #7
copy:   lda leave,x
        sta $033c,x
        dex
        bpl copy
        lda #$fe
        sta $dc00
wait:   lda $dc01
        and #$20
        bne wait
        jmp $033c
leave:  lda #$06
        sta $de00
        jmp $fce2
`);
  b0.set(fromSource('nmi.prg', `.pc = $e300
        lda #$40
        sta $de00
`).bytes, 0x300);
  b0.set([0x00, 0xe3], 0x1ffa);
  return makeCrt({ name: 'MENU', hw: 1, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(bank => ({ bank, load: 0x8000, bytes: bank ? new Uint8Array(0x2000).fill(0xea) : b0 })) });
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
  it('is started at READY as with nothing in the port, the cartridge with it', () => {
    const { A, p: proj } = project(GAME), cart = attachCart(PLAIN, 'plain.crt');
    const p = ok(reasmDebugProgram(A, proj, { attach: cart }));
    expect([p.start, p.entry, p.entryFrom, p.resume]).toEqual(['run', 0x080d, 'basic', null]);
    expect([p.cart!.attached, p.cart!.own, p.cart!.image === cart.image, p.cart!.bases.size]).toEqual([cart.text, undefined, true, 0]);
    expect(reasmStartText(A, proj, null, cart).text).toBe(`Mimir's C64 is switched on with ${cart.text} attached and gets it to READY, past the cartridge's start menu; there it puts it in memory as LOAD leaves it and types RUN at READY (the BASIC line's SYS 2061)`);
    expect(reasmStartText(A, proj, 'LOAD"BOOT",8,1', cart).text).toBe(`Mimir's C64 is switched on with ${cart.text} attached and gets it to READY, past the cartridge's start menu; there it types LOAD"BOOT",8,1 at READY, and the file starts itself as the KERNAL loads it`);
    // at an address asked for too
    const from = ok(reasmDebugProgram(A, proj, { attach: cart, from: 0x0810 }));
    expect([from.start, from.entry, from.cart!.attached]).toEqual(['sys', 0x0810, cart.text]);
    // a BASIC program with no SYS has no start there, as without a cartridge
    const basic = project(fromSource('basic.prg', `.pc = $0801
        .byte $07, $08, $0a, $00, $99, $00, $00, $00
`));
    expect('problem' in reasmDebugProgram(basic.A, basic.p, { attach: cart })).toBe(true);
  });

  it('with the start left to the cartridge: from the C64\'s reset with the cartridge in the port and its files in memory', () => {
    const { A, p: proj } = project(GAME), cart = { ...attachCart(PLAIN, 'plain.crt'), own: true };
    const p = ok(reasmDebugProgram(A, proj, { attach: cart }));
    expect([p.start, p.entry, p.entryFrom, p.load, p.resume, p.port, p.io]).toEqual(['reset', 0x080d, 'label', null, null, null, null]);
    expect(p.cart!.own).toBe(true);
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

  it('with the start left to the cartridge it is not started at an address, and a BASIC program with no SYS can be there', () => {
    const { A, p: proj } = project(GAME), cart = { ...attachCart(PLAIN, 'plain.crt'), own: true };
    const r = reasmDebugProgram(A, proj, { attach: cart, from: 0x080d });
    expect('problem' in r && r.problem).toMatch(/is attached to Mimir's C64 with the start left to the cartridge: the C64 starts from the cartridge's reset, not at an address\. Let Mimir start the program at READY/);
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
  it('is taken past the cartridge\'s start menu to READY, where the program is started; its freeze button is there as the program runs', () => {
    const { A, p: proj } = project(GAME), cart = attachCart(menu(), 'ar.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    // F3 pressed in its menu, RUN typed at READY: at the program's first instruction, as with nothing in the port
    expect([m.cartStart, m.cartWay, m.typed, m.cpu.pc, m.here(), m.attached, m.atReady]).toEqual(['ready', { key: 'F3' }, 'RUN', 0x080d, 0x080d, cart.text, false]);
    expect([...m.m.ram.subarray(0x0801, 0x0806)]).toEqual([0x0b, 0x08, 0x0a, 0x00, 0x9e]);
    expect([...m.m.input.keys]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    m.runUntil(null, 20);
    expect([m.end, m.canFreeze]).toEqual([null, true]);
    expect(m.freeze()).toBe(true);
    m.step();
    expect([m.cpu.pc, m.here(), m.cart!.frozen]).toEqual([0xe300, NOWHERE + 0xe300, true]);
    // the same key the next time (kept for the image), and at an address asked for: SYS typed
    const again = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart, from: 0x0810 })), { roms: roms! });
    expect([again.cartStart, again.cartWay, again.typed, again.cpu.pc]).toEqual(['ready', { key: 'F3' }, 'SYS2064', 0x0810]);
    // with the start left to it the C64 waits in its menu, the program in memory
    const own = reasmC64(ok(reasmDebugProgram(A, proj, { attach: { ...cart, own: true } })), { roms: roms! });
    expect([own.cartStart, own.cartWay, own.typed, own.cpu.pc]).toEqual(['own', null, '', 0x8009]);
    expect([...own.m.ram.subarray(0x0801, 0x0806)]).toEqual([0x0b, 0x08, 0x0a, 0x00, 0x9e]);
  });

  it('the C64\'s reset button starts the cartridge anew: its start menu comes, the program still in memory, and nothing is pressed in it', () => {
    const { A, p: proj } = project(GAME), cart = attachCart(menu(), 'ar.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cartStart, m.cpu.pc]).toEqual(['ready', 0x080d]);
    m.runUntil(null, 2000);
    // (after its Normal reset the cartridge is switched off: RAM at $8000)
    expect(m.m.map[0x80]).toBeLessThanOrEqual(1);
    m.reset();
    expect([m.cpu.pc, m.resets]).toEqual([0xfce2, 1]);
    // the KERNAL finds CBM80 and starts the cartridge, which waits in its menu's key loop
    const inCart = (x: AsmC64) => x.here() >= NOWHERE && x.cpu.pc >= 0x8000 && x.cpu.pc < 0xa000;
    expect(m.runUntil(inCart, 1_000_000)).toBe('stopped');
    m.runUntil(null, 200_000);
    expect([inCart(m), m.end, m.cartStart]).toEqual([true, null, 'ready']);
    expect([...m.m.ram.subarray(0x0803, 0x0806), m.m.ram[0x080d]]).toEqual([0x0a, 0x00, 0x9e, 0xee]);
    // F3 by hand leaves the menu for READY, as on the C64
    m.setKeys([C64_KEYS.F3]);
    expect(m.runUntil(x => x.cpu.pc === 0xe5cd && x.m.map[0xe5] === 3 && !x.m.ram[0xc6], 5_000_000)).toBe('stopped');
    expect(m.m.ram[0x080d]).toBe(0xee);
  });

  it('one that never gets to READY stands at its first instruction, the program in memory, and its ROM is not the listing\'s', () => {
    const { A, p: proj } = project(GAME, HIGH), cart = attachCart(PLAIN, 'plain.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cartStart, m.cartWay]).toEqual(['stuck', null]);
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

  it('one that leaves the start to the C64 is at READY by itself: the program is started there', () => {
    const { A, p: proj } = project(HIGH), cart = attachCart(SILENT, 'silent.crt');
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cartStart, m.cartWay, m.typed, m.cpu.pc, m.atReady, m.m.ram[0xc000]]).toEqual(['ready', { key: null }, 'SYS49152', 0xc000, false, 0xee]);
    // an Assembler's run too (its check has the PRG)
    const p = ok(reasmDebugProgram(A, proj));
    const prg = new Uint8Array(HIGH.bytes.length + 2); prg[0] = 0x00; prg[1] = 0xc0; prg.set(HIGH.bytes, 2);
    const a = new AsmC64({ ...p, asm: { prg, written: p.asm.written } }, { roms: roms!, cart: attachedCartFor(cart, p.asm.written) });
    expect([a.cartStart, a.typed, a.cpu.pc, a.attached]).toEqual(['ready', 'SYS49152', 0xc000, cart.text]);
  });

  it('with the start left to it, one that leaves the start to the C64 stands at READY, the program still in memory', () => {
    const { A, p: proj } = project(HIGH), cart = { ...attachCart(SILENT, 'silent.crt'), own: true };
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cartStart, m.atReady, m.cpu.pc, m.attached]).toEqual(['own', true, 0xe5cd, cart.text]);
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

/** real cartridges, where they are on this machine: the key that leaves each one's start menu for READY */
const REAL: [string, string, string | null][] = [
  ['C:/C64/CRT/bacchus.CRT', 'Action Replay 5.1', 'F3'],
  ['C:/C64/CRT/ar-75hacked.CRT', 'Action Replay 7.5', 'F3'],
  ['C:/C64/CRT/ss5-pal.crt', 'Super Snapshot 5', 'F7'],
  ['C:/C64/vice/GTK3VICE-3.10-win64/bin/RetroReplay.crt', 'VICE\'s Retro Replay', null],
];
describe.skipIf(!roms)('real cartridges attached: past the start menu to READY, the program run from there', () => {
  for (const [file, name, key] of REAL) it.skipIf(!existsSync(file))(`${name}: ${key ?? 'no key'}`, () => {
    const { A, p: proj } = project(GAME), cart = attachCart(new Uint8Array(readFileSync(file)), file.split('/').pop()!);
    const m = reasmC64(ok(reasmDebugProgram(A, proj, { attach: cart })), { roms: roms! });
    expect([m.cartStart, m.cartWay, m.typed, m.cpu.pc]).toEqual(['ready', { key }, 'RUN', 0x080d]);
    // the program runs: the border's colour counts
    const b0 = m.text().border;
    m.runUntil(null, 9);
    expect([m.end, m.text().border !== b0 || m.cpu.pc >= 0x080d]).toEqual([null, true]);
    if (cart.freezer) expect(m.canFreeze).toBe(true);
  });
});
