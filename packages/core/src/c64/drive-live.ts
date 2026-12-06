/* The 1541's CPU followed as it runs (spec 13.2c: the drive's code beside the listing while the whole C64 is
 * debugged). The drive runs behind the C64 (Sindri's Drive): caught up with it (AsmC64.driveCaughtUp), its CPU stands
 * where a real 1541's would at the C64's cycle, so the two can be read side by side, an instruction of the C64's at a
 * time. Here: what the drive's CPU and the drive are at now (driveNow), and its memory around its PC read as code
 * (driveLiveLines), made to agree with the instructions that ran (Drive.ran: every instruction the drive's CPU started
 * since the drive went on the bus, in its RAM and in the DOS ROM), each with what its operand is in a 1541 and how many
 * times it ran.
 */
import type { C64 } from '@mimir/sindri';
import { liveLines, type LiveLine } from '../reasm-debug';
import { rom1541Routine } from '../drivecode';
import { DRIVE_CPU_WORDS, driveCpuPart, driveOperandNote, type DriveCpuPart } from './drive-cpu';

type Drive = NonNullable<C64['drive']>;

/** The drive's memory at `a` as its CPU has it, read without anything happening: its 2 KB of RAM (there again up to
 *  $17FF, and at $2000, $4000 and $6000 with the VIAs), the DOS ROM (twice from $8000); a VIA's register reads 0. */
export function drivePeek(d: Drive, a: number): number {
  a &= 0xffff;
  if (a >= 0x8000) return d.rom[a & 0x3fff];
  a &= 0x1fff;
  return a < 0x1800 ? d.ram[a & 0x7ff] : 0;
}

/** a line of the serial bus: low, and who pulls it low (the C64, the drive: both can) */
export interface BusLine { low: boolean; c64: boolean; drive: boolean }

/** What the 1541 is at: its CPU's registers, the part of its memory the PC is in (its own code in RAM, a part of the
 *  DOS) with the DOS routine that starts there when it is one known, the head's track (18.5: between two), the motor,
 *  the LED, whether a disk is in, the serial bus's three lines, and its cycles since it was powered on. */
export interface DriveNow {
  pc: number; a: number; x: number; y: number; s: number; p: number;
  jammed: boolean;
  part: DriveCpuPart; where: string; routine: string | null;
  track: number; motor: boolean; led: boolean; disk: boolean;
  atn: BusLine; clk: BusLine; data: BusLine;
  cycles: number;
}

export function driveNow(d: Drive): DriveNow {
  const c = d.cpu, b = d.via1.outB, part = driveCpuPart(c.pc & 0x8000 ? c.pc : c.pc & 0x1fff);
  return {
    pc: c.pc, a: c.a, x: c.x, y: c.y, s: c.s, p: c.p, jammed: c.jammed,
    part, where: DRIVE_CPU_WORDS[part], routine: c.pc >= 0x8000 ? rom1541Routine(c.pc | 0xc000) : null,
    track: d.halftrack / 2, motor: d.motorOn, led: d.ledOn, disk: !!d.disk,
    atn: { low: d.c64Atn, c64: d.c64Atn, drive: false },
    clk: { low: d.clkLow, c64: d.c64Clk, drive: (b & 0x08) !== 0 },
    // (the drive pulls DATA low by itself while ATN and its acknowledge bit differ)
    data: { low: d.dataLow, c64: d.c64Data, drive: (b & 0x02) !== 0 || d.c64Atn !== ((b & 0x10) !== 0) },
    cycles: d.cycles,
  };
}

/** The addresses shown around a PC, from `from` to `to` (excluded): from the page before the PC's to two pages after
 *  it, so that they stay the same while the PC is in a page (a loop that runs does not move the lines). */
export function liveSpan(pc: number): { from: number; to: number } {
  const page = pc & 0xff00;
  return { from: Math.max(0, page - 0x100), to: Math.min(0x10000, page + 0x300) };
}

/** a line of the drive's memory read as code (LiveLine), with what its operand is in a 1541 (a VIA's register, a
 *  routine of the DOS ROM it calls) and the times an instruction started there */
export interface DriveLiveLine extends LiveLine { note: string | null; times: number }

/**
 * The drive's memory around its PC read as code (the addresses of liveSpan, or `span`), as the debugger's live code
 * reads the C64's (liveLines): the instructions that ran and the one at the PC start a line.
 */
export function driveLiveLines(d: Drive, span: { from: number; to: number } = liveSpan(d.cpu.pc)): DriveLiveLine[] {
  const peek = (a: number) => drivePeek(d, a), ran = d.ran;
  return liveLines(peek, ran?.op ?? null, d.cpu.pc, span.from, span.to).map(l => ({
    ...l, note: l.data ? null : driveOperandNote(peek, l.a), times: ran ? ran.times[l.a] : 0,
  }));
}

/** a serial bus line in words: `high`, `low (C64)`, `low (drive)`, `low (C64 + drive)` */
export function busLineText(l: BusLine): string {
  if (!l.low) return 'high';
  return `low (${l.c64 && l.drive ? 'C64 + drive' : l.c64 ? 'C64' : 'drive'})`;
}
