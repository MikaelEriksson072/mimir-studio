/* Mimir's own SID player (spec 8.6): a tune played in a C64 of Mimir's own, with neither VICE nor DeepSID. The C64
 * is Sindri's (CPU, VIC timing, both CIAs), the SID the one that makes the sound of Mimir's C64 (c64/sid-chip.ts), and
 * what runs in it is the PRG VICE is given (c64/sidplayer.ts): the tune's bytes and the driver that puts them where
 * the player runs, calls init with the song in A, X and Y and then play once a frame from a raster interrupt. So a tune
 * plays here by the same rules as in VICE: a sample player's timer interrupts, a snapshot's player played on, the
 * routines put next to a block that give init what the program gives it.
 *
 * It needs no ROM files: with none, Sindri's stand-ins have the pieces of the KERNAL the driver goes through (the
 * interrupt entries and their ends). A tune that calls the KERNAL or BASIC itself needs the real ones (VICE's, when
 * Settings → Toolchain has it): with the stand-ins it stops there, and `end` says where.
 *
 * The driver's own start (the bytes moved, the screen written) is run before anything is heard, so the tune's time is
 * counted from where its init is called. The time play takes each frame is measured between the driver's call of it
 * and its return: the raster time the driver shows as a bar in the border in VICE.
 */
import { C64, POWER_ON, readyC64, standInRoms, type Roms } from '@mimir/sindri';
import type { Addr } from '../types';
import { h2, h4 } from '../util/hex';
import { SidChip, type SidModel } from './sid-chip';
import { sidPlayer, type SidPlayer, type SidPlayerOptions } from './sidplayer';

/** a PAL C64's cycles a second, a raster line and a frame */
const CLOCK = 985_248, LINE = 63, FRAME = 312 * LINE;
/** the driver's own start may take this long (a block of 50 KB moved takes under a second) */
const START_CYCLES = 3 * CLOCK;

export interface TunePlayerOptions {
  /** the output's samples a second */
  rate: number;
  model?: SidModel;
  /** the C64's ROMs (VICE's); null or left out: Sindri's stand-ins */
  roms?: Roms | null;
}

/** the time play took, in the C64's cycles (with those the VIC held the CPU up, and an interrupt taken in it): the
 *  last call, the longest since the song started, and how many calls there were */
export interface TunePlayTime { last: number; max: number; calls: number }

export class TunePlayer {
  /** the PRG it runs and what its driver says of it (the port, its warnings) */
  readonly player: SidPlayer;
  /** the ROMs it runs with: where they came from, and whether they are Sindri's stand-ins */
  readonly roms: string;
  readonly standIn: boolean;
  readonly song: number;
  /** why it stopped (the CPU met a JAM, the driver never got to the tune's init); null: it plays on */
  end: string | null = null;
  /** the writes to the volume register ($d418) since the song started: a tune that plays samples through it makes
   *  thousands a second */
  volumeWrites = 0;
  private readonly m: C64;
  private readonly sid: SidChip;
  private c0 = 0;
  private readonly call: Addr; private readonly back: Addr;
  private callAt = -1;
  private readonly time: TunePlayTime = { last: 0, max: 0, calls: 0 };

  constructor(tune: SidPlayerOptions, o: TunePlayerOptions) {
    const p = this.player = sidPlayer(tune);
    this.song = (tune.song ?? 0) & 0xff;
    // the C64: at READY with the real ROMs; with the stand-ins as it is powered on, with what the driver and a tune
    // look at set as the KERNAL leaves it (PAL at $02a6, the keyboard's ports, the IRQ and NMI vectors)
    let m = o.roms ? readyC64(o.roms) : null;
    this.standIn = !m;
    if (!m) {
      m = new C64(standInRoms());
      m.ram.set(POWER_ON);
      m.ram.fill(0, 0x0002, 0x0100); m.ram.fill(0, 0x0200, 0x0400);
      m.ram[0x02a6] = 1;
      m.ram[0x0314] = 0x31; m.ram[0x0315] = 0xea; m.ram[0x0316] = 0x66; m.ram[0x0317] = 0xfe; m.ram[0x0318] = 0x47; m.ram[0x0319] = 0xfe;
      m.write(0xdc02, 0xff); m.write(0xdc03, 0x00);
    }
    this.m = m;
    this.roms = this.standIn ? 'stand-ins' : o.roms!.source;
    const prg = p.prg, load = prg[0] | (prg[1] << 8);
    m.ram.set(prg.subarray(2), load);
    m.cpu.pc = 0x080d; m.cpu.s = 0xf6; m.cpu.i = 1;
    this.call = p.marks.call ?? -1; this.back = p.marks.back ?? -1;
    this.sid = new SidChip({ rate: o.rate, model: o.model, at: m.cycles });
    // the driver's start, unheard: up to where the first song is about to be started
    const start = p.marks.start;
    for (const until = m.cycles + START_CYCLES; m.cpu.pc !== start && !this.end;) {
      if (m.cycles >= until) { this.end = `the player's driver did not get to the tune's init (the CPU is at $${h4(m.cpu.pc)})`; break; }
      this.step();
    }
    this.c0 = m.cycles;
    this.sid.sync(m.sidRegs, m.cycles);
    m.onSidWrite = (reg, value, at) => { if (reg === 0x18) this.volumeWrites++; this.sid.write(reg, value, at); };
  }

  /** one instruction, and an interrupt that is due after it */
  private step(): void {
    const m = this.m, cpu = m.cpu, iWas = cpu.i, pc = cpu.pc;
    if (pc === this.call) this.callAt = m.cycles;
    else if (pc === this.back && this.callAt >= 0) {
      const t = this.time, n = m.cycles - this.callAt;
      t.last = n; t.calls++; if (n > t.max) t.max = n;
      this.callAt = -1;
    }
    // (the VIC's bad lines and sprite fetches hold the CPU up first)
    m.dmaWait();
    const n = cpu.step();
    m.icount++;
    if (cpu.jammed) { this.end = this.jamText(pc); return; }
    m.advance(n);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }

  private jamText(pc: Addr): string {
    const m = this.m, rom = pc >= 0xe000 ? 'the KERNAL' : pc >= 0xa000 && pc < 0xc000 ? 'BASIC' : null;
    const inRom = rom && m.peek(pc) !== m.ram[pc];
    if (inRom && this.standIn) return `the tune ran into ${rom} at $${h4(pc)}, which Mimir's stand-in ROMs do not have: with VICE set in Settings → Toolchain its ROMs are used`;
    return `the CPU stopped at $${h4(pc)} (a JAM, opcode $${h2(m.peek(pc))})${inRom ? ` in ${rom}` : ''}`;
  }

  /**
   * The C64 run on for `cycles` of its time: the sound of that time (-1 to 1, at the rate asked for). Once it has
   * stopped (`end`) the time still goes: the SID sounds on as its registers were left.
   */
  run(cycles: number): Float32Array {
    const m = this.m, until = m.cycles + Math.max(0, Math.round(cycles));
    while (m.cycles < until && !this.end) this.step();
    // (stopped: the C64's time goes on without its CPU)
    if (m.cycles < until) m.cycles = until;
    this.sid.run(m.cycles);
    return this.sid.take();
  }

  /** the tune's time since its init was called, in seconds and in frames */
  get seconds(): number { return (this.m.cycles - this.c0) / CLOCK; }
  get frames(): number { return Math.floor((this.m.cycles - this.c0) / FRAME); }

  /** the SID's registers as last written ($d400-$d418) */
  get regs(): Uint8Array { return this.sid.regs; }
  /** a voice's envelope now, 0-255 */
  level(voice: number): number { return this.sid.level(voice); }
  /** the time of play's calls; null: nothing is called each frame (a sample player whose init starts what plays) */
  get playTime(): TunePlayTime | null { return this.call < 0 ? null : this.time; }
  /** $01 while the tune plays */
  get port(): number { return this.player.port; }

  get model(): SidModel { return this.sid.model; }
  set model(v: SidModel) { if (v !== this.sid.model) this.sid.setModel(v); }
  /** the voices that are not heard, a bit each (bit 0: voice 1) */
  get muted(): number { return this.sid.muted; }
  set muted(v: number) { this.sid.muted = v & 7; }

  /** a byte of the C64's memory as the CPU reads it now */
  peek(a: Addr): number { return this.m.peek(a & 0xffff); }
}

/** raster lines of a count of cycles, to a tenth */
export const tuneLines = (cycles: number): number => Math.round(cycles / LINE * 10) / 10;
