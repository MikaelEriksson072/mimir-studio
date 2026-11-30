/* Raster time (asm-raster.ts, spec 10.7): each interrupt of a program running in the whole C64, on the raster. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { RasterLog, rasterSummary } from '../src/asm-raster';
import { checkAsm } from '../src/asm-project';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

describe('the raster log', () => {
  it('places a cycle on the raster: its frame, line and cycle', () => {
    const log = new RasterLog(1000, 10, 5);
    expect(log.place(1000)).toEqual({ frame: 0, line: 10, cycle: 5 });
    expect(log.place(1000 + 63)).toEqual({ frame: 0, line: 11, cycle: 5 });
    expect(log.place(1000 + 302 * 63 - 5)).toEqual({ frame: 1, line: 0, cycle: 0 });
  });

  it('follows interrupts to their RTI, inside one another, and those that never return', () => {
    const log = new RasterLog(0, 0, 0);
    log.taken('irq', 'raster', 0xff48, 0xf0, 63 * 100 + 10, 63 * 100, 100);
    log.ran(0xff48, false, 63 * 100 + 20);
    log.ran(0x1000, true, 63 * 100 + 30);
    log.ran(0x1003, true, 63 * 100 + 40);
    // an NMI inside it, which returns
    log.taken('nmi', 'cia2', 0x2000, 0xec, 63 * 100 + 50, 63 * 100 + 45, null);
    log.ran(0x2000, true, 63 * 100 + 60);
    log.returned(0xec, 63 * 100 + 70);
    log.ran(0xea31, false, 63 * 100 + 200);
    log.returned(0xf0, 63 * 101 + 10);
    const [irq, nmi] = log.spans;
    expect(irq).toMatchObject({ handler: 0x1000, line: 100, cycle: 10, own: 30, end: 63, wait: 10, lost: false });
    expect(nmi).toMatchObject({ handler: 0x2000, own: 10, end: 20 });
    expect(log.busy).toBe(false);
    // one that never returns: its return pushed over
    log.taken('irq', 'raster', 0x3000, 0xf0, 63 * 400, 63 * 400, 88);
    log.dropped(0xf0, 2);
    expect(log.spans[2].lost).toBe(true);
    expect(log.busy).toBe(false);
  });

  it('sums the spans up by routine: its lines, cycles and jitter, and the share of the frame they take', () => {
    const log = new RasterLog(0, 0, 0), F = FRAME_CYCLES;
    for (let f = 0; f < 10; f++) {
      log.taken('irq', 'raster', 0x1000, 0xf0, f * F + 100 * 63 + 9 + (f % 3), f * F + 100 * 63, 100);
      log.ran(0x1000, true, f * F + 100 * 63 + 600);
      log.returned(0xf0, f * F + 100 * 63 + 700);
    }
    const s = rasterSummary(log.spans, 9);
    expect(s.frames).toBe(10);
    expect(s.routines).toHaveLength(1);
    const r = s.routines[0];
    expect(r).toMatchObject({ addr: 0x1000, own: true, source: 'raster', count: 10, perFrame: 1, lines: [100], compares: [100], cycle: [9, 11] });
    expect(r.cycles).toEqual([691 - 2, 691]);
    expect(r.spanLines).toEqual([12, 12]);
    expect(s.busy).toBeCloseTo(690 / F, 3);
    expect(s.warnings).toEqual([]);
    expect(s.lastFrame).toHaveLength(1);
    // the frame running, its IRQ not come yet: once a frame still (the whole frames counted)
    const on = rasterSummary(log.spans, 10);
    expect(on.routines[0].perFrame).toBe(1);
    expect(on.busy).toBeCloseTo(690 / F, 3);
  });
});

/** a raster IRQ through the KERNAL's vector at $0314 on line $80: the border lighter for a delay of 100 loops, then the
 *  KERNAL's own IRQ ($ea31); CIA 1's IRQ off */
const KERNAL_IRQ = `BasicUpstart2(start)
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
  inc $d020
  ldx #100
!d:
  dex
  bne !d-
  dec $d020
  asl $d019
  jmp $ea31
`;

/** two raster IRQs of its own (the ROMs out, its own vector at $fffe), each setting the other: line 50 and line 200 */
const TWO_IRQS = `BasicUpstart2(start)
start:
  sei
  lda #$35
  sta $01
  lda #$7f
  sta $dc0d
  lda $dc0d
  lda #<top
  sta $fffe
  lda #>top
  sta $ffff
  lda #50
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
top:
  pha
  lda #<bottom
  sta $fffe
  lda #>bottom
  sta $ffff
  lda #200
  sta $d012
  asl $d019
  pla
  rti
bottom:
  pha
  lda #<top
  sta $fffe
  lda #>top
  sta $ffff
  lda #50
  sta $d012
  asl $d019
  pla
  rti
`;

/** a raster IRQ whose routine takes longer than a frame (an outer loop of 30 around 256 inner ones) */
const TOO_LONG = KERNAL_IRQ.replace('  ldx #100\n!d:\n  dex\n  bne !d-\n', '  ldy #30\n!o:\n  ldx #0\n!d:\n  dex\n  bne !d-\n  dey\n  bne !o-\n');

/** a raster IRQ the main program holds up: it runs with the I flag set for most of each frame */
const HELD_UP = KERNAL_IRQ.replace('loop:\n  jmp loop\n', 'loop:\n  sei\n  ldy #12\n!o:\n  ldx #0\n!w:\n  dex\n  bne !w-\n  dey\n  bne !o-\n  cli\n  nop\n  jmp loop\n');

describe.skipIf(!roms)('the raster time of a program in the whole C64', () => {
  const run = (src: string, frames = 12) => {
    const c = checkAsm({ 'main.asm': src }, 'main.asm', 'kickass');
    const m = new AsmC64(c, { roms: roms! });
    m.runFor(FRAME_CYCLES * frames, null);
    return { c, m, s: m.rasterTime(a => c.check.labels.get(a) ?? null) };
  };

  it('a raster IRQ through the KERNAL: its routine, the line it starts on, its own cycles and those to its RTI', () => {
    const { c, s } = run(KERNAL_IRQ);
    const irq = [...c.check.labels].find(([, n]) => n === 'irq')![0];
    expect(s.routines).toHaveLength(1);
    const r = s.routines[0];
    expect(r).toMatchObject({ addr: irq, own: true, kind: 'irq', source: 'raster', compares: [0x80], lines: [0x80] });
    expect(r.perFrame).toBe(1);
    // its own code: the KERNAL's way in through $0314 and the 100 loops of 5 cycles; then $ea31 to the RTI
    expect(r.ownCycles![0]).toBeGreaterThan(500);
    expect(r.ownCycles![1]).toBeLessThan(650);
    expect(r.cycles![0]).toBeGreaterThan(r.ownCycles![1]);
    expect(r.spanLines![1]).toBeGreaterThanOrEqual(Math.ceil(r.cycles![1] / 63));
    // (the main program's jmp: a start within 3 cycles)
    expect(r.cycle[1] - r.cycle[0]).toBeLessThanOrEqual(3);
    expect(s.warnings).toEqual([]);
    expect(s.busy).toBeGreaterThan(0.02);
    expect(s.busy).toBeLessThan(0.2);
  });

  it('two raster IRQs of its own (the ROMs out): each a routine, on its line, with no ROM in its time', () => {
    const { c, s } = run(TWO_IRQS);
    const at = (n: string) => [...c.check.labels].find(([, x]) => x === n)![0];
    expect(s.routines.map(r => [r.addr, r.lines, r.source])).toEqual([[at('top'), [50], 'raster'], [at('bottom'), [200], 'raster']]);
    for (const r of s.routines) {
      expect(r.perFrame).toBe(1);
      // its own code to its RTI
      expect(r.cycles![1] - r.ownCycles![1]).toBe(0);
      expect(r.cycles![1]).toBeLessThan(63);
    }
    expect(s.lastFrame.map(x => x.line)).toEqual([50, 200]);
  });

  it('a plain program has the KERNAL\'s CIA 1 IRQ only: no routine of its own', () => {
    const { s } = run('BasicUpstart2(start)\nstart:\n  jmp start\n', 6);
    expect(s.routines).toHaveLength(1);
    expect(s.routines[0]).toMatchObject({ own: false, source: 'cia1', addr: 0xff48 });
    expect(s.routines[0].ownCycles).toBeNull();
  });

  it('warns of a routine longer than a frame, and of a raster IRQ the I flag held up', () => {
    const long = run(TOO_LONG, 8).s;
    expect(long.warnings.map(w => w.msg).join('\n')).toMatch(/^irq took [\d,]+ cycles, more than a frame \(19,656\)/m);
    const held = run(HELD_UP, 12).s;
    expect(held.warnings.map(w => w.msg).join('\n')).toMatch(/^irq started up to \d+ cycles after its raster line came .*the I flag held it up/m);
  });
});
