/* What happens in each cycle of each raster line (vic-cycles.ts, spec 10.7 Rastertid per cykel): the CPU's cycles and
 * the VIC's of a whole C64's frame, and each in words, after the VIC timing chart's rows. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AsmC64, FRAME_CYCLES, type AsmC64Options } from '../src/asm-c64';
import { findC64Roms } from '../src/node';
import { CycleLog, CYCLE_KINDS, cpuCycleAt, cpuCycleRole, cycleKind, cycleLines, cycleSay, CPU_WORDS, VIC_WORDS, type VicCycles } from '../src/c64/vic-cycles';

const roms = findC64Roms();
const fixture = (p: string) => new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/vic-frames', p)));
const run = (prg: Uint8Array, frames: number) => {
  const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
  const m = new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
  m.cyclesOn = true;
  m.runFor(frames * FRAME_CYCLES, null);
  return m;
};
/** 10 SYS2062: jmp * under the KERNAL's screen */
const LOOP = new Uint8Array([0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x32, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x0e, 0x08]);
const kindAt = (c: VicCycles, line: number, cycle: number) => CYCLE_KINDS[cycleKind(c, line * 63 + cycle) & 7];
const row = (c: VicCycles, line: number) => Array.from({ length: 63 }, (_, s) => kindAt(c, line, s)[0]).join('');

describe.skipIf(!roms)('the cycles of a whole C64\'s frame', () => {
  it('has every cycle of the last frame: the main program\'s, the KERNAL\'s IRQ, and the CPU stopped on the bad lines', () => {
    const m = run(LOOP, 3), c = m.vicCycles()!;
    expect(c.beam).toBeNull();
    expect([c.cpu.length, c.vic.length]).toEqual([312 * 63 * CPU_WORDS, 312 * 63 * VIC_WORDS]);
    // every cycle is the CPU's own, one it stood still in, or an interrupt's sequence
    const counts: Record<string, number> = {};
    for (let i = 0; i < 312 * 63; i++) { const k = CYCLE_KINDS[cycleKind(c, i) & 7]; counts[k] = (counts[k] ?? 0) + 1; }
    expect(counts.none).toBeUndefined();
    // 25 bad lines: the jmp's reads wait from cycle 11 to 53 (43 cycles), with no write to go on with
    expect(counts.bad).toBe(25 * 43);
    expect(counts.sprites).toBeUndefined();
    // the KERNAL's IRQ once a frame (CIA 1's timer): seven cycles taken, then its routine
    expect(counts.taken).toBe(7);
    expect(counts.irq).toBeGreaterThan(200);
    expect(counts.main + counts.irq + counts.bad + counts.taken).toBe(312 * 63);
    // a line with no bad line and no interrupt: jmp $080e over and over, three cycles each
    const quiet = Array.from({ length: 312 }, (_, L) => L).find(L => /^m+$/.test(row(c, L)) && L > 60 && (L - 51) % 8)!;
    const first = Array.from({ length: 3 }, (_, s) => s).find(s => cpuCycleAt(c, quiet * 63 + s)!.k === 0)!;
    expect([0, 1, 2].map(k => cpuCycleAt(c, quiet * 63 + first + k))).toMatchObject([
      { pc: 0x080e, here: 0x080e, ins: 'jmp $080e', k: 0, n: 3, write: false, ctx: 0 }, { k: 1, n: 3 }, { k: 2, n: 3 }]);
    expect(cycleSay(c, quiet, first).cpu).toBe('jmp $080e at $080E: cycle 1 of 3, reads the opcode');
    expect(cycleSay(c, quiet, first + 2, null, a => `line ${a - 0x080d}`).cpu).toBe('jmp $080e at $080E (line 1): cycle 3 of 3, reads the address\'s high byte');
    // the first cycle of an instruction is told (16), a write too (8)
    expect(cycleKind(c, quiet * 63 + first) & 16).toBe(16);
    expect(cycleKind(c, quiet * 63 + first + 1) & 16).toBe(0);
  });

  it('says a bad line cycle by cycle: BA low from cycle 11, the VIC without the bus for three cycles, then the screen\'s 40 bytes', () => {
    const m = run(LOOP, 3), c = m.vicCycles()!, lines = m.vicLines(), L = 51;
    expect(row(c, L).slice(11, 54)).toBe('b'.repeat(43));
    const say = (s: number) => cycleSay(c, L, s, lines[L]);
    // BA goes low; the CPU stops at its next read
    expect(say(10).ba).toBe('high: the CPU runs');
    expect(say(11).ba).toBe('low for the bad line\'s fetches: the CPU stops at its next read');
    expect(say(11).cpu).toMatch(/^stopped by the VIC \(BA is low\): it waits to go on with cycle \d of 3 of jmp \$080e at \$080E$/);
    expect(say(11).first).toMatch(/^DRAM refresh: reads \$3F[0-9A-F]{2}$/);
    // cycle 13 (the chart's 14): VC from VCBASE, VMLI and (a bad line) RC cleared
    expect(say(13).does).toEqual(['VC ← VCBASE ($000), VMLI ← 0', 'RC ← 0 (a bad line)']);
    // the first c-access: the VIC has the bus (BA low three cycles), the screen's first byte and its colour
    expect(say(14).second).toBe('c-access: the screen\'s byte at $0400 is $20, its colour at $D800 is $E, into the line buffer\'s place 0');
    // the first g-access: the character's first pixel row, from the character ROM
    expect(say(15).first).toBe('g-access: the character\'s pixel row 0 at $D100 in the character ROM is $00');
    expect(say(15).second).toBe('c-access: the screen\'s byte at $0401 is $20, its colour at $D801 is $E, into the line buffer\'s place 1');
    expect(say(54).first).toMatch(/^g-access: the character's pixel row 0 at \$D[0-9A-F]{3} in the character ROM is/);
    expect(say(54).second).toBe('the CPU\'s');
    expect(say(54).ba).toBe('high: the CPU runs');
    // cycle 57 (the chart's 58): RC counted
    expect(say(57).does).toEqual(['RC 0 → 1']);
    // the border's edges with 40 columns: off in cycle 16 (line 51 is the top line: the vertical border's flip-flop
    // is cleared there first), on in cycle 56
    expect(say(16).does).toEqual(['the vertical border\'s flip-flop is cleared (the top line, DEN set)', 'the border goes off (its left edge)']);
    expect(cycleSay(c, 52, 16).does).toEqual(['the border goes off (its left edge)']);
    expect(say(56).does).toEqual(['the border goes on (its right edge)']);
    // the last line of a character row: RC 7, VCBASE takes VC and the VIC goes idle
    expect(cycleSay(c, 58, 57).does).toEqual(['VCBASE ← VC ($028)', 'idle state (RC was 7)']);
    // in idle state: the byte at $3FFF
    expect(cycleSay(c, 20, 30).first).toMatch(/^g-access in idle state: the byte at \$3FFF is \$[0-9A-F]{2}$/);
    // the sprites' pointers, with no sprite on: the pointer read, then an idle access
    expect(cycleSay(c, 20, 0).first).toMatch(/^p-access: sprite 3's pointer at \$07FB is \$[0-9A-F]{2}$/);
    expect(cycleSay(c, 20, 1).first).toBe('idle access: reads $3FFF');
    expect(cycleSay(c, 20, 57).first).toMatch(/^p-access: sprite 0's pointer at \$07F8 is/);
    // as lines, a label each
    expect(cycleLines(say(13)).map(l => l[0])).toEqual(['Cycle', 'CPU', 'VIC ϕ1', 'ϕ2', 'VIC', 'BA']);
    expect(cycleLines(say(13))[0][1]).toBe('line 51, cycle 13 (the timing chart\'s 14 of 63)');
  });

  it('says the interrupt taken and its routine: seven cycles, three of them pushes, then the routine in an IRQ', () => {
    const m = run(LOOP, 3), c = m.vicCycles()!;
    let at = -1;
    for (let i = 0; i < 312 * 63 && at < 0; i++) if ((cycleKind(c, i) & 7) === 6 && cpuCycleAt(c, i)!.k === 0) at = i;
    const say = (k: number) => cycleSay(c, Math.floor((at + k) / 63), (at + k) % 63).cpu;
    expect(say(0)).toBe('an IRQ is taken, to $FF48: cycle 1 of 7, a read, not used');
    expect(say(2)).toBe('an IRQ is taken, to $FF48: cycle 3 of 7, pushes the return address\'s high byte');
    expect(say(6)).toBe('an IRQ is taken, to $FF48: cycle 7 of 7, reads the vector\'s high byte');
    expect([2, 3, 4].every(k => cycleKind(c, at + k) & 8)).toBe(true);
    // the KERNAL's routine starts with PHA: its third cycle pushes
    expect(say(7)).toBe('pha at $FF48: cycle 1 of 3, reads the opcode, in an IRQ\'s routine');
    expect(say(9)).toBe('pha at $FF48: cycle 3 of 3, pushes a byte on the stack, in an IRQ\'s routine');
    expect(CYCLE_KINDS[cycleKind(c, at + 7) & 7]).toBe('irq');
  });

  it('stopped, has this frame before the beam and the frame before from it on', () => {
    const m = run(LOOP, 3);
    m.runUntil(m.untilLine(120), 100_000);
    const b = m.beam(), c = m.vicCycles(true)!;
    expect(c.beam).toBe(b.line * 63 + b.cycle);
    expect(cycleSay(c, 119, 10).before).toBe(false);
    expect(cycleSay(c, 121, 10).before).toBe(true);
    expect(cycleLines(cycleSay(c, 121, 10))[0][1]).toBe('line 121, cycle 10 (the timing chart\'s 11 of 63) · the frame before');
    // both frames are whole: no cycle without the CPU's part or the VIC's
    for (let i = 0; i < 312 * 63; i++) { expect(cycleKind(c, i) & 7).not.toBe(0); expect(c.vic[i * VIC_WORDS + 3]).not.toBe(0); }
    // a step on: the cycles of the instruction that ran are this frame's now
    const before = c.beam!;
    m.step();
    const d = m.vicCycles(true)!;
    expect(d.beam! - before).toBe(3);
    expect(cpuCycleAt(d, before)).toMatchObject({ ins: 'jmp $080e', k: 0 });
  });

  it('says the sprites\' cycles: their fetches, the CPU stopped for them, DMA on and off', () => {
    // sprites.asm: eight sprites at Y 60, and again from Y 112
    const m = run(fixture('sprites.prg'), 100), c = m.vicCycles()!, lines = m.vicLines();
    const L = lines.findIndex(u => !!u && u.sprites === 0xff && !u.bad);
    expect(L).toBeGreaterThan(0);
    // sprite 3's two cycles at the line's start: the pointer and the first byte, the second and third bytes
    const p = cycleSay(c, L, 0, lines[L]), q = cycleSay(c, L, 1, lines[L]);
    expect(p.first).toMatch(/^p-access: sprite 3's pointer at \$[0-9A-F]{4} is \$[0-9A-F]{2}$/);
    expect(p.second).toMatch(/^s-access: sprite 3's first byte at \$[0-9A-F]{4} is \$[0-9A-F]{2}$/);
    expect(q.first).toMatch(/^s-access: sprite 3's second byte at \$[0-9A-F]{4} is \$[0-9A-F]{2}$/);
    expect(q.second).toMatch(/^s-access: sprite 3's third byte at \$[0-9A-F]{4} is \$[0-9A-F]{2}$/);
    expect(p.ba).toBe('low for the sprites\' fetches: the CPU stops at its next read');
    // the CPU stands still for them somewhere in the line
    expect(row(c, L)).toMatch(/s/);
    // the line the sprites' Y is: their DMA goes on in cycle 54 or 55
    let on: string[] = [];
    for (let l = 0; l < 312 && !on.length; l++) for (const s of [54, 55]) on = on.concat(cycleSay(c, l, s).does.filter(t => /DMA on/.test(t)));
    expect(on[0]).toBe('sprites 0, 1, 2, 3, 4, 5, 6, 7: DMA on (enabled, Y is the line), MCBASE ← 0');
    // and in cycle 57 MC takes MCBASE
    expect(cycleSay(c, L, 57).does).toContain('sprites 0, 1, 2, 3, 4, 5, 6, 7: MC ← MCBASE');
  });

  it('keeps the cycles only while it is told to: none with the switch off, from then on with it on, the same picture either way', () => {
    const c = { ok: true, entry: 0x080e, entryFrom: 'basic', asm: { prg: LOOP, written: new Uint8Array(0x10000) }, check: { names: new Map(), lines: [], mem: new Uint8Array(0x10000), written: new Uint8Array(0x10000) } };
    const make = () => new AsmC64(c as unknown as ConstructorParameters<typeof AsmC64>[0], { roms: roms! } as AsmC64Options);
    const off = make(), on = make();
    expect(off.cyclesOn).toBe(false);
    on.cyclesOn = true;
    for (const m of [off, on]) m.runFor(3 * FRAME_CYCLES, null);
    expect(off.vicCycles()).toBeNull();
    expect(off.vicCycles(true)).toBeNull();
    // (keeping them changes nothing of the run: the clock, the registers and the picture are the same)
    expect(off.cycles).toBeGreaterThan(2 * FRAME_CYCLES);
    expect([off.cycles, off.cpu.pc, off.cpu.a]).toEqual([on.cycles, on.cpu.pc, on.cpu.a]);
    expect(Buffer.from(off.picture().pixels).equals(Buffer.from(on.picture().pixels))).toBe(true);
    // switched on in the middle of a run: nothing of what ran before, the cycles from there on
    off.cyclesOn = true;
    const none = off.vicCycles(true)!;
    expect(Array.from({ length: 312 * 63 }, (_, i) => cycleKind(none, i) & 7).every(k => k === 0)).toBe(true);
    off.runFor(2 * FRAME_CYCLES, null);
    const kept = off.vicCycles()!;
    expect(Array.from({ length: 312 * 63 }, (_, i) => cycleKind(kept, i) & 7).every(k => k !== 0)).toBe(true);
    off.cyclesOn = false;
    expect(off.vicCycles()).toBeNull();
  });
});

describe('CycleLog', () => {
  it('puts an instruction\'s cycles where it waited: the cycles stood still in before the read they held up', () => {
    const log = new CycleLog();
    log.at(1000, 10, 60);
    // sta $d020 (4 cycles, the last a write), held three cycles before its second cycle: over the line's end
    log.ran(0xc000, 0xc000, 0xd0208d, 4, 0b1000, 0, Uint8Array.from([0, 3, 3, 3]));
    const c = log.frame(11 * 63 + 4);
    const kinds = Array.from({ length: 7 }, (_, k) => cycleKind(c, 10 * 63 + 60 + k));
    expect(kinds.map(k => CYCLE_KINDS[k & 7])).toEqual(['main', 'sprites', 'sprites', 'sprites', 'main', 'main', 'main']);
    expect(kinds.map(k => k & 24)).toEqual([16, 0, 0, 0, 0, 0, 8]);
    expect(cpuCycleAt(c, 11 * 63 + 3)).toMatchObject({ ins: 'sta $d020', k: 3, n: 4, write: true });
    expect(cycleSay(c, 10, 61).cpu).toBe('stopped by the VIC (BA is low): it waits to go on with cycle 2 of 4 of sta $d020 at $C000');
    expect(cycleSay(c, 11, 3).cpu).toBe('sta $d020 at $C000: cycle 4 of 4, writes');
  });

  it('turns to a new frame as the cycles go over a frame\'s end, and lets go of what it has when the clock goes back', () => {
    const log = new CycleLog();
    log.at(5000, 311, 61);
    log.ran(0x1000, 0x1000, 0xea, 2, 0, 1, null);
    log.at(5002, 0, 0);
    log.ran(0x1001, 0x1001, 0xea, 2, 0, 1, null);
    // the frame before has the first instruction at its end, this one the second at its start
    expect(cpuCycleAt(log.frame(null), 311 * 63 + 61)).toMatchObject({ pc: 0x1000, ctx: 1 });
    expect(cpuCycleAt(log.frame(2), 0)).toMatchObject({ pc: 0x1001 });
    // back in time: nothing kept
    log.at(4000, 100, 0);
    expect(cpuCycleAt(log.frame(null), 311 * 63 + 61)).toBeNull();
    expect(cpuCycleAt(log.frame(2), 0)).toBeNull();
  });

  it('names each cycle of an instruction', () => {
    const roles = (op: number, n: number, writes: number) => Array.from({ length: n }, (_, k) => cpuCycleRole(op, k, n, (writes >> k & 1) === 1));
    expect(roles(0xad, 4, 0)).toEqual(['reads the opcode', 'reads the address\'s low byte', 'reads the address\'s high byte', 'reads the value']);
    expect(roles(0xee, 6, 0b110000)).toEqual(['reads the opcode', 'reads the address\'s low byte', 'reads the address\'s high byte', 'reads the value', 'writes the byte it read back', 'writes']);
    expect(roles(0x91, 6, 0b100000)).toEqual(['reads the opcode', 'reads the pointer\'s address', 'reads the pointer\'s low byte', 'reads the pointer\'s high byte', 'adds the index: a read, not used', 'writes']);
    expect(roles(0x20, 6, 0b011000)).toEqual(['reads the opcode', 'reads the address\'s low byte', 'a read of the stack, not used', 'pushes a byte on the stack', 'pushes a byte on the stack', 'reads the address\'s high byte']);
    expect(roles(0x60, 6, 0)).toEqual(['reads the opcode', 'reads the next byte, not used', 'a read of the stack, not used', 'pulls a byte from the stack', 'pulls a byte from the stack', 'a read to count the PC up, not used']);
    expect(roles(0xd0, 4, 0)).toEqual(['reads the opcode', 'reads the offset', 'branch taken: a read, not used', 'a page crossed: a read, not used']);
    expect(roles(0xbd, 5, 0)).toEqual(['reads the opcode', 'reads the address\'s low byte', 'reads the address\'s high byte', 'adds the index: a read, not used', 'reads the value']);
    expect(roles(0xea, 2, 0)).toEqual(['reads the opcode', 'reads the next byte, not used']);
    expect(roles(0xa9, 2, 0)).toEqual(['reads the opcode', 'reads the operand']);
    expect(roles(0x6c, 5, 0)).toEqual(['reads the opcode', 'reads the address\'s low byte', 'reads the address\'s high byte', 'reads the target\'s low byte', 'reads the target\'s high byte']);
  });
});
