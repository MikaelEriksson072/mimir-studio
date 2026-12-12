/* The re-assembler's debugger with a cartridge project (spec 13.2c): the cartridge in the whole C64's expansion port,
 * started from reset, its banks' places the listing's bank addresses. */
import { describe, expect, it } from 'vitest';
import { analyze, createProject, makeCrt, openCartridge, reasmC64, reasmDebugProgram, reasmMachine, reasmProfile, reasmStartText, reasmRunFindings, SPACE, NOWHERE, type ReasmDebugProgram } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

/** a chip's 8 KB: the code from $8000, $ff after it */
const chip = (src: string): Uint8Array => { const b = new Uint8Array(0x2000).fill(0xff); b.set(fromSource('chip.prg', src).bytes); return b; };

/** Bank 0 of a Magic Desk cartridge: started by the KERNAL (CBM80), it copies a routine to $0340 that shows bank 2,
 *  calls its routine at $8003, shows bank 0 again and comes back. */
const BANK0 = chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
        ldx #$ff
        txs
        ldx #13
copy:   lda tramp,x
        sta $0340,x
        dex
        bpl copy
        lda #$02
        jmp $0340
tramp:  sta $de00
        jsr $8003
        lda #$00
        sta $de00
        jmp back
back:   inc $d020
hang:   jmp hang
`);
/** the other banks: three bytes of data, then a routine that leaves the bank's mark in $0401 */
const bankN = (mark: number) => chip(`.pc = $8000
        .byte 1, 1, 1
        lda #${mark}
        sta $0401
        rts
`);

const find = (b: Uint8Array, ...bytes: number[]) => { for (let i = 0; i < b.length; i++) if (bytes.every((v, k) => b[i + k] === v)) return 0x8000 + i; throw new Error('not found'); };
const START = BANK0[0] | (BANK0[1] << 8), TRAMP = find(BANK0, 0x8d, 0x00, 0xde, 0x20), BACK = find(BANK0, 0xee, 0x20, 0xd0);

const MAGIC = makeCrt({ name: 'TEST', hw: 19, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: BANK0 }, { bank: 1, load: 0x8000, bytes: bankN(0x11) }, { bank: 2, load: 0x8000, bytes: bankN(0x22) }] });

const cartProject = (crt: Uint8Array) => {
  const { cart, files } = openCartridge('test.crt', crt);
  const p = createProject({ files, cart });
  const A = analyze(p);
  return { A, p, program: reasmDebugProgram(A, { cart }) };
};
const ok = (r: ReasmDebugProgram | { problem: string }): ReasmDebugProgram => { if ('problem' in r) throw new Error(r.problem); return r; };

describe('a cartridge project for the debugger', () => {
  it('is the cartridge for the C64\'s port, its banks where the listing has them', () => {
    const p = ok(cartProject(MAGIC).program);
    expect(p.start).toBe('reset');
    expect(p.entry).toBe(START);
    expect(p.cart!.image.hw).toBe(19);
    expect(p.cart!.image.chips.map(c => c.bank)).toEqual([0, 1, 2]);
    // each bank a space of the listing: its ROML at the space's $8000
    expect([...p.cart!.bases]).toEqual([[0, { lo: 0x8000, hi: -1 }], [1, { lo: SPACE + 0x8000, hi: -1 }], [2, { lo: 2 * SPACE + 0x8000, hi: -1 }]]);
    expect(p.check.written.length).toBe(3 * SPACE);
    expect(p.check.written[2 * SPACE + 0x8003]).toBe(1);
    expect(p.check.mem[2 * SPACE + 0x8004]).toBe(0x22);
    expect(p.check.written[0x0340]).toBe(0);
    expect(p.files).toEqual([]);
    const { A, p: project } = cartProject(MAGIC);
    expect(reasmStartText(A, project, null).text).toBe('Mimir\'s C64 is switched on with the cartridge in its expansion port and starts it from the reset');
  });

  it('has the project\'s chips as they are now', () => {
    const { A, p } = cartProject(MAGIC);
    const files = A.files.map((f, i) => (i === 1 ? { ...f, bytes: f.bytes.map((v, k) => (k === 4 ? 0x33 : v)) } : f));
    const r = ok(reasmDebugProgram({ ...A, files }, { cart: p.cart }));
    expect(r.cart!.image.chips[1].bytes[4]).toBe(0x33);
    expect(r.cart!.image.chips[2].bytes[4]).toBe(0x22);
  });

  it('says why it cannot be debugged: from an address, a kind of cartridge Mimir\'s C64 does not have, memory only', () => {
    const { A, p } = cartProject(MAGIC);
    expect(reasmDebugProgram(A, { cart: p.cart }, { from: 0x8009 })).toEqual({ problem: expect.stringContaining('starts from the C64\'s reset') });
    const other = cartProject(makeCrt({ hw: 29, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: BANK0 }] }));
    expect(other.program).toEqual({ problem: expect.stringContaining('no cartridge of this kind (Final Cartridge Plus') });
    expect(() => reasmMachine(ok(cartProject(MAGIC).program))).toThrow(/whole C64/);
    expect(reasmDebugProgram(A, {})).toEqual({ problem: expect.stringContaining('no cartridge image') });
  });
});

describe.skipIf(!roms)('a cartridge debugged in the whole C64', () => {
  it('starts from reset and stands at the cartridge\'s first instruction; a bank\'s code is at its bank address', () => {
    const { A, program } = cartProject(MAGIC), p = ok(program);
    const m = reasmC64(p, { roms: roms! });
    expect(m.typed).toBe('');
    expect(m.cpu.pc).toBe(START);
    expect(m.here()).toBe(START);
    expect(m.space).toBe(0);
    expect(m.instructions).toBe(0);
    // on into bank 2's routine, called from the code copied to RAM
    expect(m.runUntil(x => x.here() === 2 * SPACE + 0x8003, 100_000)).toBe('stopped');
    expect(m.cpu.pc).toBe(0x8003);
    expect(m.space).toBe(2);
    expect(m.cart!.bank).toBe(2);
    expect(m.atHere).toBe(0x0343);
    // (the 64 KB as the CPU sees them: bank 2's ROM at $8000, the copied routine in RAM)
    expect(m.memory()[0x8004]).toBe(0x22);
    expect(m.memory()[0x0340]).toBe(0x8d);
    expect(m.m.ram[0x8004]).not.toBe(0x22);
    // back in bank 0
    expect(m.runUntil(x => x.here() === BACK, 100_000)).toBe('stopped');
    expect(m.space).toBe(0);
    expect(m.peek(0x0401)).toBe(0x22);
    // what ran is kept by bank address: bank 2's routine, not bank 1's, and bank 0's start
    expect(m.cover![2 * SPACE + 0x8003]).toBe(0x1a9);
    expect(m.cover![SPACE + 0x8003]).toBe(0);
    expect(m.cover![START]).toBe(0x178);
    expect(m.cover![0x0340]).toBe(0x18d);
    // the trace too
    const pcs = m.trace!.last().map(t => t.pc);
    expect(pcs).toContain(2 * SPACE + 0x8005);
    expect(pcs).toContain(0x0343);
    // the findings: the routine in RAM is bank 0's bytes, copied; bank 2's routine ran, which the listing has as data
    // (nothing in the banks' code calls it: the call is in the copy), its three bytes of data before it did not
    expect(reasmRunFindings(p, m.cover!, m.m.ram, A)).toEqual([
      { kind: 'copied', start: 0x0340, end: 0x034e, from: TRAMP },
      { kind: 'code', start: 2 * SPACE + 0x8003, end: 2 * SPACE + 0x8009, type: 'data' },
    ]);
    // the profile: bank 2's routine by its bank address
    const prof = reasmProfile(p, m.profile, new Map([[START, 'start'], [2 * SPACE + 0x8003, 'mark2']]));
    expect(prof.routines.find(r => r.name === 'mark2')).toMatchObject({ addr: 2 * SPACE + 0x8003, cycles: 2 + 4 + 6, calls: 1 });
    expect(prof.routines.some(r => r.name === 'start')).toBe(true);
    expect(prof.other).toBeGreaterThan(0);
  });

  it('data of a bank that runs is a finding at its bank address', () => {
    // bank 1's routine called at its data bytes' place: $8000 there is 01 01 01 (ora ($01,x) …)
    const b0 = BANK0.slice(), at = TRAMP - 0x8000;
    b0[at + 4] = 0x00;
    const { A, program } = cartProject(makeCrt({ hw: 19, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: b0.map((v, i) => (i === find(b0, 0xa9, 0x02) - 0x8000 + 1 ? 1 : v)) }, { bank: 1, load: 0x8000, bytes: bankN(0x11) }] }));
    const p = ok(program), m = reasmC64(p, { roms: roms! });
    expect(m.runUntil(x => x.here() === BACK, 100_000)).toBe('stopped');
    const found = reasmRunFindings(p, m.cover!, m.m.ram, A).filter(f => f.kind === 'code');
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].start).toBe(SPACE + 0x8000);
  });

  it('an Ultimax cartridge stands at its reset vector\'s instruction; a bank the listing does not have is nowhere', () => {
    const rom = new Uint8Array(0x2000).fill(0xea);
    rom.set([0x78, 0x4c, 0x01, 0xe0]);
    rom.set([0x00, 0xe0, 0x00, 0xe0, 0x00, 0xe0], 0x1ffa);
    const p = ok(cartProject(makeCrt({ hw: 0, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes: rom }] })).program);
    expect(p.entry).toBe(0xe000);
    const m = reasmC64(p, { roms: roms! });
    expect(m.cpu.pc).toBe(0xe000);
    expect(m.here()).toBe(0xe000);
    m.step();
    expect(m.cover![0xe000]).toBe(0x178);
    // a Magic Desk cartridge of which the project has only bank 0: bank 1's code is in no listing
    const { A, p: proj } = cartProject(MAGIC);
    const one = ok(reasmDebugProgram({ ...A, files: A.files.slice(0, 1) }, { cart: proj.cart }));
    const m2 = reasmC64(one, { roms: roms! });
    m2.poke(0xde00, 1);
    expect(m2.here(0x8003)).toBe(NOWHERE + 0x8003);
    expect(m2.space).toBe(0);
  });
});

describe.skipIf(!roms)('a freezer debugged in the whole C64', () => {
  it('the freeze button: the cartridge takes the machine as the CPU takes the NMI, its routine where the listing has the bank', () => {
    // an Action Replay: bank 0 starts (CBM80) and counts a byte of the screen; its NMI routine, at $e300 in Ultimax
    // mode (the bank's $8300), ends the freeze
    const b0 = chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
loop:   inc $0400
        jmp loop
`);
    b0.set(fromSource('nmi.prg', `.pc = $e300
        lda #$40
        sta $de00
`).bytes, 0x300);
    b0.set([0x00, 0xe3], 0x1ffa);
    const { program } = cartProject(makeCrt({ hw: 1, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(bank => ({ bank, load: 0x8000, bytes: bank ? bankN(bank) : b0 })) }));
    const p = ok(program), m = reasmC64(p, { roms: roms! });
    expect(m.cpu.pc).toBe(0x8009);
    expect(m.canFreeze).toBe(true);
    m.runUntil(null, 10);
    expect(m.freeze()).toBe(true);
    // (the NMI is taken after the instruction it is in)
    m.step();
    expect(m.cpu.pc).toBe(0xe300);
    expect(m.here()).toBe(0x8300);
    expect([m.cart!.frozen, m.cart!.ramAtLo, m.cart!.exrom, m.cart!.game]).toEqual([true, true, 1, 0]);
    expect(m.stack().some(e => e.ret?.by === 'interrupt')).toBe(true);
    // its RAM is at $8000 now: what would run there is no chip's
    expect(m.here(0x8009)).toBe(NOWHERE + 0x8009);
    expect(m.freeze()).toBe(false);
    // what ran in the bank at $e300 is kept where the listing has it
    m.step();
    expect(m.cover![0x8300]).toBe(0x1a9);
    // sta $de00: the freeze ends, an 8 KB cartridge again
    m.step();
    expect([m.cart!.frozen, m.cart!.ramAtLo, m.here(0x8009), m.canFreeze]).toEqual([false, false, 0x8009, true]);
  });

  it('a plain cartridge has no freeze button', () => {
    const m = reasmC64(ok(cartProject(MAGIC).program), { roms: roms! });
    expect([m.canFreeze, m.freeze()]).toEqual([false, false]);
  });
});

describe.skipIf(!roms)('an older freezer debugged in the whole C64', () => {
  it('an Expert: the image is its RAM, and its code at $e000 over the C64\'s own memory is where the listing has the file', () => {
    // $e100: sei / jmp $e101, the reset vector to it
    const ram = new Uint8Array(0x2000).fill(0xea);
    ram.set([0x78, 0x4c, 0x01, 0xe1], 0x100);
    ram.set([0x00, 0xe1, 0x00, 0xe1, 0x00, 0xe1], 0x1ffa);
    const p = ok(cartProject(makeCrt({ hw: 6, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: ram }] })).program);
    const m = reasmC64(p, { roms: roms! });
    expect(m.cpu.pc).toBe(0xe100);
    expect(m.here()).toBe(0x8100);
    expect(m.canFreeze).toBe(true);
    m.step();
    expect(m.cover![0x8100]).toBe(0x178);
    // (the C64's RAM is where it is: Ultimax by the lines only)
    m.poke(0x4000, 0x5a);
    expect(m.peek(0x4000)).toBe(0x5a);
  });

  it('an Action Replay MK4 starts with bank 1, and its freeze shows bank 0', () => {
    const b1 = chip(`.pc = $8000
        .word start, start
        .byte $c3, $c2, $cd, $38, $30
start:  sei
loop:   inc $0400
        jmp loop
`);
    const b0 = bankN(0x10);
    b0.set([0xea, 0x4c, 0x00, 0xe3], 0x300);
    b0.set([0x00, 0xe3], 0x1ffa);
    const { program } = cartProject(makeCrt({ hw: 30, exrom: 0, game: 1, chips: [b0, b1, bankN(0x12), bankN(0x13)].map((bytes, bank) => ({ bank, load: 0x8000, bytes })) }));
    const m = reasmC64(ok(program), { roms: roms! });
    expect([m.cpu.pc, m.cart!.bank, m.here()]).toEqual([0x8009, 1, SPACE + 0x8009]);
    expect(m.freeze()).toBe(true);
    m.step();
    expect([m.cpu.pc, m.cart!.bank, m.here(), m.cart!.frozen]).toEqual([0xe300, 0, 0x8300, true]);
  });
});
