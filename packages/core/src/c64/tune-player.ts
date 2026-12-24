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
 *
 * A tune for two or three SIDs (SidPlayerOptions.sids) has a chip for each, in stereo by runStereo: the first to the
 * left, the second to the right, a third in the middle. One made for an NTSC C64 (`ntsc`) has that clock: its pitch and
 * the seconds are an NTSC C64's, and with the driver's timer (`timer`) the calls of play too. The VIC is a PAL C64's all
 * the same: a tune that times itself by raster lines runs by 312 of 63 cycles.
 */
import { C64, POWER_ON, readyC64, standInRoms, type Roms } from '@mimir/sindri';
import type { Addr } from '../types';
import { h2, h4 } from '../util/hex';
import { SidChip, type SidModel } from './sid-chip';
import { sidPlayer, type SidPlayer, type SidPlayerOptions } from './sidplayer';

/** a C64's cycles a second, a raster line and a frame: PAL's, and an NTSC C64's */
const PAL = { clock: 985_248, line: 63, frame: 312 * 63 }, NTSC = { clock: 1_022_727, line: 65, frame: 263 * 65 };
/** how much of each SID the left and the right have, by how many there are: each side adds up to 1 */
const PAN: readonly (readonly [number, number])[][] = [[[1, 1]], [[0.85, 0.15], [0.15, 0.85]], [[0.6, 0.1], [0.1, 0.6], [0.3, 0.3]]];
/** the driver's own start may take this long (a block of 50 KB moved takes under a second) */
const START_CYCLES = 3 * PAL.clock;

export interface TunePlayerOptions {
  /** the output's samples a second */
  rate: number;
  /** the model of every SID; `models`: of each */
  model?: SidModel;
  models?: readonly SidModel[];
  /** the C64's ROMs (VICE's); null or left out: Sindri's stand-ins */
  roms?: Roms | null;
  /** The tune run without its sound, which takes most of the time: each write to its SIDs from the first song's start on
   *  is told here in place of a chip (`run` gives no samples then). */
  writes?: (reg: number, value: number, at: number, chip: number) => void;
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
  /** the C64's cycles a second, as the tune's time is counted (run) */
  readonly clock: number;
  private readonly m: C64;
  /** a chip for each SID of the tune, the one at $d400 first, and the writes to each one's volume register */
  private readonly chips: SidChip[];
  private readonly volumes: number[];
  private readonly made: typeof PAL;
  private c0 = 0;
  private readonly call: Addr; private readonly back: Addr;
  private callAt = -1;
  private readonly time: TunePlayTime = { last: 0, max: 0, calls: 0 };

  constructor(tune: SidPlayerOptions, o: TunePlayerOptions) {
    const p = this.player = sidPlayer(tune);
    this.song = (tune.song ?? 0) & 0xff;
    this.made = tune.ntsc ? NTSC : PAL;
    this.clock = this.made.clock;
    // the C64: at READY with the real ROMs; with the stand-ins as it is powered on, with what the driver and a tune
    // look at set as the KERNAL leaves it (PAL at $02a6, the keyboard's ports, the IRQ and NMI vectors)
    let m = o.roms ? readyC64(o.roms) : null;
    this.standIn = !m;
    if (!m) {
      m = new C64(standInRoms());
      m.ram.set(POWER_ON);
      m.ram.fill(0, 0x0002, 0x0100); m.ram.fill(0, 0x0200, 0x0400);
      m.ram[0x0314] = 0x31; m.ram[0x0315] = 0xea; m.ram[0x0316] = 0x66; m.ram[0x0317] = 0xfe; m.ram[0x0318] = 0x47; m.ram[0x0319] = 0xfe;
      m.write(0xdc02, 0xff); m.write(0xdc03, 0x00);
    }
    m.ram[0x02a6] = tune.ntsc ? 0 : 1;
    const sids = (tune.sids ?? []).slice(0, 2);
    if (sids.length) m.setExtraSids(sids);
    this.m = m;
    this.roms = this.standIn ? 'stand-ins' : o.roms!.source;
    const prg = p.prg, load = prg[0] | (prg[1] << 8);
    m.ram.set(prg.subarray(2), load);
    m.cpu.pc = 0x080d; m.cpu.s = 0xf6; m.cpu.i = 1;
    this.call = p.marks.call ?? -1; this.back = p.marks.back ?? -1;
    this.chips = (o.writes ? [] : [0xd400, ...sids]).map((_, i) => new SidChip({ rate: o.rate, model: o.models?.[i] ?? o.model, clock: this.clock, at: m.cycles }));
    this.volumes = [0xd400, ...sids].map(() => 0);
    // the driver's start, unheard: up to where the first song is about to be started
    const start = p.marks.start;
    for (const until = m.cycles + START_CYCLES; m.cpu.pc !== start && !this.end;) {
      if (m.cycles >= until) { this.end = `the player's driver did not get to the tune's init (the CPU is at $${h4(m.cpu.pc)})`; break; }
      this.step();
    }
    this.c0 = m.cycles;
    this.chips.forEach((c, i) => c.sync(i ? m.extraSids[i - 1].regs : m.sidRegs, m.cycles));
    m.onSidWrite = (reg, value, at, chip) => { if (reg === 0x18) this.volumes[chip]++; if (o.writes) o.writes(reg, value, at, chip); else this.chips[chip].write(reg, value, at); };
  }

  /** the writes to the volume register ($d418; with more SIDs than one the one of them it is written most in) since the
   *  song started: a tune that plays samples through it makes thousands a second */
  get volumeWrites(): number { return Math.max(...this.volumes); }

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
   * The C64 run on for `cycles` of its time: the sound of that time (-1 to 1, at the rate asked for), of all its SIDs
   * together. Once it has stopped (`end`) the time still goes: the SID sounds on as its registers were left.
   */
  run(cycles: number): Float32Array {
    const s = this.sounds(cycles);
    if (!s.length) return new Float32Array(0);
    return s.length === 1 ? s[0] : mixed(s, s.map(() => 1 / s.length));
  }

  /** As run, for two sides. With one SID they are the same sound (the same array). */
  runStereo(cycles: number): { left: Float32Array; right: Float32Array } {
    const s = this.sounds(cycles);
    if (s.length === 1) return { left: s[0], right: s[0] };
    const pan = PAN[s.length - 1];
    return { left: mixed(s, pan.map(p => p[0])), right: mixed(s, pan.map(p => p[1])) };
  }

  /** the C64 run on: each SID's sound */
  private sounds(cycles: number): Float32Array[] {
    const m = this.m, until = m.cycles + Math.max(0, Math.round(cycles));
    while (m.cycles < until && !this.end) this.step();
    // (stopped: the C64's time goes on without its CPU)
    if (m.cycles < until) m.cycles = until;
    return this.chips.map(c => { c.run(m.cycles); return c.take(); });
  }

  /** the tune's time since its init was called, in seconds and in frames */
  get seconds(): number { return (this.m.cycles - this.c0) / this.made.clock; }
  get frames(): number { return Math.floor((this.m.cycles - this.c0) / this.made.frame); }
  /** how many SIDs it plays on (three voices each) */
  get sids(): number { return this.chips.length; }

  /** the SID's registers as last written ($d400-$d418); regsOf: those of another SID (0: the first) */
  get regs(): Uint8Array { return this.chips[0].regs; }
  regsOf(sid: number): Uint8Array { return this.chips[sid].regs; }
  /** a voice's envelope now, 0-255 (0-2 the first SID's, 3-5 the second's, 6-8 the third's) */
  level(voice: number): number { return this.chips[(voice / 3) | 0]?.level(voice % 3) ?? 0; }
  /** the time of play's calls; null: nothing is called each frame (a sample player whose init starts what plays) */
  get playTime(): TunePlayTime | null { return this.call < 0 ? null : this.time; }
  /** the C64's cycle now */
  get cycle(): number { return this.m.cycles; }
  /** play is being run now */
  get inPlay(): boolean { return this.callAt >= 0; }
  /** $01 while the tune plays */
  get port(): number { return this.player.port; }

  /** the first SID's model; set: every one's */
  get model(): SidModel { return this.chips[0].model; }
  set model(v: SidModel) { this.models = this.chips.map(() => v); }
  /** each SID's model */
  get models(): SidModel[] { return this.chips.map(c => c.model); }
  set models(v: readonly SidModel[]) { this.chips.forEach((c, i) => { if (v[i] != null && v[i] !== c.model) c.setModel(v[i]); }); }
  /** the voices that are not heard, a bit each (bit 0: voice 1; bits 3-5 the second SID's, 6-8 the third's) */
  get muted(): number { return this.chips.reduce((n, c, i) => n | (c.muted << (i * 3)), 0); }
  set muted(v: number) { this.chips.forEach((c, i) => { c.muted = (v >> (i * 3)) & 7; }); }

  /** a byte of the C64's memory as the CPU reads it now */
  peek(a: Addr): number { return this.m.peek(a & 0xffff); }
}

/** sounds put together, so much of each */
function mixed(s: readonly Float32Array[], part: readonly number[]): Float32Array {
  const out = new Float32Array(Math.min(...s.map(x => x.length)));
  s.forEach((x, i) => { const k = part[i]; for (let j = 0; j < out.length; j++) out[j] += x[j] * k; });
  return out;
}

/** raster lines of a count of cycles, to a tenth (`ntsc`: an NTSC C64's, of 65 cycles) */
export const tuneLines = (cycles: number, ntsc = false): number => Math.round(cycles / (ntsc ? NTSC : PAL).line * 10) / 10;
