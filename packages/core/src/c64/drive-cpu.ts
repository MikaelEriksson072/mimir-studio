/* What the 1541's CPU runs (spec 10.7, the timeline of loads): its own code in its RAM (a fast loader's drive code, or
 * a job's code in a buffer), or a part of the DOS ROM. The parts of the ROM (DOS 2.6, VICE's 325302-01 + 901229-05)
 * are as its code has them and as a run shows them: the DOS's idle loop at $EBE7-$EC9D (from IDLE at $EBFF to its JMP
 * back, where a drive with nothing to do is), the serial bus at $E853-$EA9F (the ATN interrupt, LISTEN and TALK, the
 * bytes to and from the C64; its delay at $FEF3-$FF00), the disk controller at $F259-$FEF2 (the controller's set-up,
 * the job loop at $F2B0 in the interrupt, finding headers and SYNCs, reading, writing, GCR, the head's stepper, the
 * interrupt's entry at $FE67), and the rest of the DOS (its commands, files and channels, the BAM, the directory).
 * The log samples the drive's PC on each raster line (MediaLog); the code in RAM it ran is kept as it was then, with
 * how often each instruction was where the PC was, and disassembled here. */
import { disassemble, OPCODES } from '@mimir/sindri';
import { rom1541Routine, via1541 } from '../drivecode';

/** a part of what the drive's CPU runs */
export type DriveCpuPart = 'own' | 'idle' | 'bus' | 'disk' | 'dos';
export const DRIVE_CPU_PARTS: readonly DriveCpuPart[] = ['own', 'disk', 'bus', 'dos', 'idle'];

/** each part in words */
export const DRIVE_CPU_WORDS: Record<DriveCpuPart, string> = {
  own: 'its own code in RAM',
  disk: 'the disk controller (the job loop)',
  bus: 'the serial bus',
  dos: 'the DOS',
  idle: 'the DOS\'s idle loop',
};

/** the part of the 1541's memory the PC `pc` is in */
export function driveCpuPart(pc: number): DriveCpuPart {
  if (pc < 0x1800) return 'own';
  if (pc >= 0xebe7 && pc <= 0xec9d) return 'idle';
  if ((pc >= 0xe853 && pc <= 0xea9f) || (pc >= 0xfef3 && pc <= 0xff00)) return 'bus';
  if (pc >= 0xf259 && pc <= 0xfef2) return 'disk';
  return 'dos';
}

/** The drive's own code as it was in its RAM (2 KB) from `at` to `to` (the C64's cycles since the run started): the
 *  times the PC was sampled at each address (`heat`, the RAM's addresses), and the pages of RAM it ran in (bit n:
 *  page n). */
export interface DriveCodeSnap {
  at: number; to: number;
  ram: Uint8Array;
  heat: Uint32Array;
  pages: number;
  samples: number;
}

/** a line of the drive's own code: its address, its bytes, the instruction, what its operand is (a VIA register, a
 *  routine of the ROM), the times the PC was there and whether it ran (an instruction found from one that ran) */
export interface DriveCodeLine {
  addr: number; bytes: number[]; text: string; note: string | null; heat: number; ran: boolean;
}

/** what the operand of the instruction at `a` is in a 1541 (`read`: its memory): a VIA's register, a routine (or a
 *  part) of the DOS ROM it calls */
export function driveOperandNote(read: (a: number) => number, a: number): string | null {
  const op = read(a) & 0xff, lo = read((a + 1) & 0xffff) & 0xff, hi = read((a + 2) & 0xffff) & 0xff, w = lo | (hi << 8);
  const mode = OPCODES[op].mode;
  if (mode !== 'abs' && mode !== 'abx' && mode !== 'aby') return null;
  // (VIA 1 at $1800, VIA 2 at $1c00, each mirrored every 16 bytes up to $1bff and $1fff)
  const via = via1541(w & 0xfc0f);
  if (w >= 0x1800 && w < 0x2000 && via) return via.short ? `${via.name}: ${via.short}` : via.name;
  if ((op === 0x20 || op === 0x4c) && w >= 0xc000) {
    const r = rom1541Routine(w);
    return `1541 ROM: ${r ?? DRIVE_CPU_WORDS[driveCpuPart(w)]}`;
  }
  return null;
}

/**
 * The drive's own code a snapshot ran, as lines: each run of pages of the RAM the PC was seen in, from its start,
 * instruction after instruction to the end of its last page; where an instruction would go
 * over an address the PC was seen at, the lines start again from there (bytes that are data, or an instruction
 * that is the operand of another). An instruction the PC was never seen at is `ran: false` (between two that ran it
 * likely ran too: the samples are a raster line apart).
 */
export function driveCodeLines(s: DriveCodeSnap): DriveCodeLine[] {
  const read = (a: number) => s.ram[a & 0x7ff];
  const out: DriveCodeLine[] = [];
  let a = 0;
  while (a < 0x800) {
    // the next address the PC was seen at, from the start of its page (code that ran too briefly to be seen, as its
    // first instructions, is there too)
    while (a < 0x800 && !s.heat[a]) a++;
    if (a >= 0x800) break;
    a &= 0x700;
    // on to the end of the page after the last address seen in this stretch of pages
    let end = (a | 0xff) + 1;
    for (let p = a >> 8; p < 8 && (s.pages >> p) & 1; p++) end = (p + 1) << 8;
    while (a < end) {
      // (8 bytes or more of one value the PC was never seen at, as the zeros after the code: one line)
      let run = 0;
      while (a + run < end && read(a + run) === read(a) && !s.heat[(a + run) & 0x7ff]) run++;
      if (run >= 8) {
        out.push({ addr: a, bytes: new Array<number>(run).fill(read(a)), text: `.fill ${run}, $${read(a).toString(16).padStart(2, '0')}`, note: null, heat: 0, ran: false });
        a += run;
        continue;
      }
      const d = disassemble(read, a), len = d.len;
      // (an instruction over an address the PC was seen at: that address starts a line of its own)
      let cut = 0;
      for (let k = 1; k < len; k++) if (s.heat[(a + k) & 0x7ff]) { cut = k; break; }
      if (cut) {
        out.push({ addr: a, bytes: Array.from({ length: cut }, (_, k) => read(a + k)), text: `.byte ${Array.from({ length: cut }, (_, k) => '$' + read(a + k).toString(16).padStart(2, '0')).join(', ')}`, note: null, heat: s.heat[a], ran: false });
        a += cut;
        continue;
      }
      out.push({ addr: a, bytes: Array.from({ length: len }, (_, k) => read(a + k)), text: d.text, note: driveOperandNote(read, a), heat: s.heat[a], ran: s.heat[a] > 0 });
      a += len;
    }
  }
  return out;
}

/** the drive's own code as text, a line each: address, bytes, instruction and what it uses */
export function driveCodeText(s: DriveCodeSnap): string {
  return driveCodeLines(s).map(l => `$${l.addr.toString(16).padStart(4, '0')}  ${driveCodeBytes(l).padEnd(9)} ${l.note ? `${l.text.padEnd(16)}; ${l.note}` : l.text}`.trimEnd()).join('\n');
}

/** a line's bytes in hex, the first three of a .fill */
export function driveCodeBytes(l: DriveCodeLine): string {
  return l.bytes.slice(0, 3).map(b => b.toString(16).padStart(2, '0')).join(' ') + (l.bytes.length > 3 ? ' …' : '');
}
