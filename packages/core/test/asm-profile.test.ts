/* Where the time goes (asm-profile.ts, spec 10.7): a run's cycles by line and by routine, and the lines' heat. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { asmProfile, Profile, profileShare } from '../src/asm-profile';
import { asmMachine, checkAsm } from '../src/asm-project';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

/** a loop of 256 and a call to a routine with a loop of 10 */
const LOOPS = `BasicUpstart2(start)
start:
  ldx #0
loop:
  inx
  bne loop
  jsr sub
  rts
sub:
  ldy #10
!:
  dey
  bne !-
  rts
`;

describe('the profile', () => {
  it('counts the cycles and runs at each address of the program\'s own code, and the rest by where it is', () => {
    const p = new Profile();
    p.add(0x1000, 4, 'own'); p.add(0x1000, 5, 'own'); p.add(0xea31, 30, 'kernal'); p.add(0xb000, 2, 'basic'); p.add(0x0340, 3, 'other');
    p.add(0x1000, 7, 'own', false);
    p.call(0x2000); p.call(0x2000);
    expect([p.cycles[0x1000], p.runs[0x1000], p.calls[0x2000]]).toEqual([16, 2, 2]);
    expect([p.kernal, p.basic, p.other, p.total]).toEqual([30, 2, 3, 51]);
    p.reset();
    expect([p.total, p.cycles[0x1000], p.calls[0x2000]]).toEqual([0, 0, 0]);
  });

  it('a run in memory only: each line\'s cycles and runs, the routines by their labels, the calls, the heat', () => {
    const c = checkAsm({ 'main.asm': LOOPS }, 'main.asm', 'kickass');
    const m = asmMachine(c, 'kickass');
    m.profile = new Profile();
    expect(m.runUntil(null)).toBe('ended');
    const s = asmProfile(c, m.profile);
    const line = (n: number) => s.byFile.get('main.asm')!.get(n)!;
    // ldx #0 once; inx 256 times; bne 255 taken and once not; jsr; the routine's 10 loops
    expect([line(3).cycles, line(3).runs]).toEqual([2, 1]);
    expect([line(5).cycles, line(5).runs]).toEqual([512, 256]);
    expect([line(6).cycles, line(6).runs]).toEqual([255 * 3 + 2, 256]);
    expect([line(7).cycles, line(12).cycles, line(13).cycles]).toEqual([6, 20, 9 * 3 + 2]);
    // the hottest first, the hottest line's heat 8
    expect(s.lines[0]).toMatchObject({ line: 6, heat: 8 });
    expect(line(5).heat).toBe(Math.ceil(8 * Math.sqrt(512 / 767)));
    expect(line(3).heat).toBe(1);
    expect(s.routines.map(r => [r.name, r.line, r.calls])).toEqual([['loop', 5, 0], ['sub', 10, 1], ['start', 3, 0]]);
    expect(s.routines[0].cycles).toBe(512 + 767 + 6 + 6);
    expect(s.own).toBe(s.total);
    expect(profileShare(s.routines[0].cycles, s.total)).toMatch(/^\d+%$/);
    expect(profileShare(1, 100_000)).toBe('<0.1%');
  });

  it.skipIf(!roms)('a run in the whole C64: the main loop, the raster IRQ\'s routine, the KERNAL\'s ROM apart', () => {
    const src = `BasicUpstart2(start)
start:
  sei
  lda #$7f
  sta $dc0d
  lda $dc0d
  lda #<irq
  sta $0314
  lda #>irq
  sta $0315
  lda #$80
  sta $d012
  lda $d011
  and #$7f
  sta $d011
  lda #1
  sta $d01a
  asl $d019
  cli
loop:
  jmp loop
irq:
  ldx #100
!d:
  dex
  bne !d-
  asl $d019
  jmp $ea31
`;
    const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * 10, null);
    const s = asmProfile(c, m.profile);
    expect(s.total).toBeGreaterThan(FRAME_CYCLES * 9.9);
    expect(s.kernal).toBeGreaterThan(0);
    expect(s.basic).toBe(0);
    // the main loop takes the most, then the IRQ's delay loop
    expect(s.lines[0].line).toBe(21);
    expect(s.routines.map(r => r.name).slice(0, 2)).toEqual(['loop', 'irq']);
    const irq = s.routines.find(r => r.name === 'irq')!;
    // ten frames: ten IRQs of about 100 loops of 5 cycles
    expect(irq.cycles).toBeGreaterThan(10 * 500);
    expect(irq.cycles).toBeLessThan(10 * 560);
    expect(s.own + s.kernal + s.basic + s.other).toBe(s.total);
  });
});
