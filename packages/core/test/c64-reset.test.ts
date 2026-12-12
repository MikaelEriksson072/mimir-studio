/* The reset button of the whole C64 (AsmC64.reset, spec 13.2h): the reset line pulled, with the CIAs, the 1541 and the
 * cartridge in the port on it; RAM stays, nothing is typed. With a cartridge attached: attach-cart.test.ts. */
import { describe, expect, it } from 'vitest';
import { AsmC64, PAL_CLOCK } from '../src/asm-c64';
import { checkAsm } from '../src/asm-project';
import { DiskEdit } from '../src/c64/diskedit';
import { findC64Roms } from '../src/node';
import { sameState } from './helpers/same-state';

const roms = findC64Roms();
const READY_WAIT = 0xe5cd;
const sec = (s: number) => Math.round(s * PAL_CLOCK);
const runTo = (m: AsmC64, cycles: number) => { while (m.cycles < cycles) if (!m.step()) break; };
/** where the KERNAL waits for a key at READY, with nothing left to take */
const atReady = (m: AsmC64) => m.cpu.pc === READY_WAIT && m.m.map[READY_WAIT >> 8] === 3 && !m.m.ram[0xc6];
/** a line typed at READY (into the keyboard's buffer) */
const type = (m: AsmC64, line: string) => { const k = [...`${line}\r`].map(ch => (ch === '\r' ? 0x0d : ch.charCodeAt(0))); m.m.ram.set(k, 0x0277); m.m.ram[0xc6] = k.length; };

/** a program at $c000 that counts the border's colour */
const COUNT = `* = $c000
start:
  inc $d020
  jmp start
`;

describe.skipIf(!roms)('the reset button of the whole C64', () => {
  it('starts the C64 anew at its reset vector with the program still in memory; nothing is typed, and SYS starts it again', () => {
    const c = checkAsm({ 'main.asm': COUNT }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const m = new AsmC64(c, { roms: roms! });
    expect([m.typed, m.cpu.pc, m.resets]).toEqual(['SYS49152', 0xc000, 0]);
    runTo(m, sec(0.2));
    // (the KERNAL's own timer interrupt is on)
    expect(m.m.cia1.mask & 1).toBe(1);
    m.reset();
    // the KERNAL's reset routine, the CIAs' interrupts off, every ROM in view
    expect([m.cpu.pc, m.resets, m.m.cia1.mask, m.m.cia2.mask, m.m.cia2.icr, m.m.cpuPort & 7]).toEqual([0xfce2, 1, 0, 0, 0, 7]);
    expect(m.runUntil(atReady, 5_000_000)).toBe('stopped');
    expect(m.end).toBeNull();
    // READY. on the screen, the program where it was
    const screen = m.m.ram.subarray(0x0400, 0x07e8), ready = [0x12, 0x05, 0x01, 0x04, 0x19, 0x2e];
    expect(screen.some((_, i) => ready.every((v, k) => screen[i + k] === v))).toBe(true);
    expect([...m.m.ram.subarray(0xc000, 0xc003)]).toEqual([0xee, 0x20, 0xd0]);
    type(m, 'SYS49152');
    expect(m.runUntil(x => x.cpu.pc === 0xc000, 2_000_000)).toBe('stopped');
  });

  it('ends a jam: the C64 runs again', () => {
    const c = checkAsm({ 'main.asm': '* = $c000\nstart:\n  inc $d020\n  .byte $02\n' }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    expect(m.runUntil(null, 100)).toBe('ended');
    expect(m.end).toBe('jam');
    m.reset();
    expect([m.end, m.cpu.jammed, m.cpu.pc]).toEqual([null, false, 0xfce2]);
    expect(m.runUntil(atReady, 5_000_000)).toBe('stopped');
  });
});

/** LOAD"BIG",8,1 with the KERNAL's routines, then a loop that counts in the border */
const LOAD = `* = $c000
start:
  lda #1
  ldx #8
  ldy #1
  jsr $ffba
  lda #3
  ldx #<name
  ldy #>name
  jsr $ffbd
  lda #0
  jsr $ffd5
done:
  inc $d020
  jmp done
name:
  .text "BIG"
`;
function bigDisk(): Uint8Array {
  const d = DiskEdit.format('d64', 'MEDIA', '01'), b = new Uint8Array(2 + 3000);
  b[1] = 0x20;
  for (let i = 0; i < 3000; i++) b[2 + i] = (i * 7 + 1) & 0xff;
  d.add('BIG', b);
  return d.bytes;
}

describe.skipIf(!roms?.drive)('the reset button with a disk in the drive', () => {
  const c = checkAsm({ 'main.asm': LOAD }, 'main.asm', 'kickass'), disk = bigDisk();
  const done = [...c.check.labels].find(([, n]) => n === 'done')?.[0];

  it('resets the 1541 too: in the middle of a LOAD the drive starts anew, and the same LOAD goes well afterwards', () => {
    expect(c.problems).toEqual([]);
    const m = new AsmC64(c, { roms: roms!, disk });
    runTo(m, sec(3));
    // (the KERNAL's LOAD is going on, the file not in yet)
    expect(m.timeline()!.calls[0]).toMatchObject({ kind: 'load', name: 'BIG', to: null });
    m.reset();
    const d = m.m.drive!;
    expect(d.cpu.pc).toBe(d.rom[0x3ffc] | (d.rom[0x3ffd] << 8));
    expect(m.runUntil(atReady, 5_000_000)).toBe('stopped');
    // (the drive's own start-up has its time)
    runTo(m, m.cycles + sec(3));
    expect(m.runUntil(atReady, 1_000_000)).toBe('stopped');
    m.m.ram.fill(0, 0x2000, 0x2bb8);
    type(m, 'SYS49152');
    expect(m.runUntil(x => x.cpu.pc === done, 40_000_000)).toBe('stopped');
    expect([m.m.ram[0x2000], m.m.ram[0x2001], m.m.ram[0x2000 + 2999], m.m.ram[0x90] & 0xbf]).toEqual([1, 8, (2999 * 7 + 1) & 0xff, 0]);
  }, 120_000);

  it('is in the past kept: set back before it and run on, the reset comes again as it was', () => {
    const mk = () => new AsmC64(c, { roms: roms!, disk });
    const same = (a: AsmC64, b: AsmC64) => sameState(a, b, ['past', 't0']);
    const straight = (to: number) => { const s = mk(); runTo(s, sec(2.5)); s.reset(); runTo(s, to); return s; };
    const b = mk();
    b.keepPast(true);
    runTo(b, sec(2.5)); b.reset(); runTo(b, sec(5));
    expect(same(straight(sec(5)), b)).toBe(null);
    // back before the reset: the LOAD is going on
    const at = b.goTo(sec(2))!;
    const s = mk();
    runTo(s, sec(2));
    expect([at, b.resets]).toEqual([s.cycles, 0]);
    expect(same(s, b)).toBe(null);
    // forward over it in what is recorded
    const on = b.goTo(sec(4))!;
    const s2 = straight(sec(4));
    expect([on, b.resets]).toEqual([s2.cycles, 1]);
    expect(same(s2, b)).toBe(null);
  }, 120_000);
});
