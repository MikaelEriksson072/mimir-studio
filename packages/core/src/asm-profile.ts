/* =====================================================================
 * Where the time goes (spec 10.7, Profile): the cycles a run of the Assembler's program spends at each address, in the
 * whole C64 (AsmC64) or in memory only (asmMachine), summed up by line of the sources and by routine (from a label to
 * the next). Each instruction's cycles go to its address: in the whole C64 with the cycles a badline or a sprite's
 * fetches held the CPU up, and an interrupt's 7 to its first instruction. The program's own code (the bytes its sources
 * write, RAM there) is counted by address; the rest by where it is: the KERNAL's ROM, BASIC's, other code (RAM the
 * sources do not write: code the program copied, the stack). JSRs are counted by their target: how often a routine is
 * called. asmProfile gives the lines' heat (eight steps, the hottest line the hottest step) for the editor's margin.
 * ===================================================================== */
import type { Addr } from './types';
import type { AsmCheck } from './asm-project';

/** where an instruction ran: the program's own code, a ROM, or other RAM */
export type ProfileWhere = 'own' | 'kernal' | 'basic' | 'other';

export class Profile {
  /** the cycles of the program's own instructions at each address, and how many times each ran */
  readonly cycles: Float64Array;
  readonly runs: Uint32Array;
  /** the JSRs to each address (from any code) */
  readonly calls: Uint32Array;
  /** addresses are counted as they are given, not as the CPU's 16 bits: a cartridge's banks, each where the listing
   *  has it (a bank address) */
  private readonly wide: boolean;
  /** the cycles outside the program's own code: the KERNAL's ROM, BASIC's, other code */
  kernal = 0; basic = 0; other = 0;
  /** all the cycles counted */
  total = 0;

  /** `size`: how many addresses are counted (more than the CPU's 64 KB: a cartridge's banks, by bank address) */
  constructor(size = 0x10000) {
    this.cycles = new Float64Array(size); this.runs = new Uint32Array(size); this.calls = new Uint32Array(size);
    this.wide = size > 0x10000;
  }

  /** an instruction at `pc` ran for `cycles` (`ran` false: the cycles of an interrupt taken, given to its first one) */
  add(pc: Addr, cycles: number, where: ProfileWhere, ran = true): void {
    this.total += cycles;
    if (where === 'own') { const a = this.wide ? pc : pc & 0xffff; this.cycles[a] += cycles; if (ran) this.runs[a]++; }
    else if (where === 'kernal') this.kernal += cycles;
    else if (where === 'basic') this.basic += cycles;
    else this.other += cycles;
  }

  /** a JSR to `target` */
  call(target: Addr): void { const a = this.wide ? target : target & 0xffff; if (a < this.calls.length) this.calls[a]++; }

  /** counting starts again (Reset) */
  reset(): void {
    this.cycles.fill(0); this.runs.fill(0); this.calls.fill(0);
    this.kernal = this.basic = this.other = this.total = 0;
  }
}

/** where an address is when it is not the program's own code, by the ROM that would be there (memory only: no ROMs) */
export const profileWhereOf = (a: Addr): ProfileWhere => ((a & 0xffff) >= 0xe000 ? 'kernal' : (a & 0xffff) >= 0xa000 && (a & 0xffff) < 0xc000 ? 'basic' : 'other');

/** a line of the sources: its cycles, how many times it ran (its instruction that ran most), its step of heat (1-8) */
export interface ProfileLine { file: string; line: number; cycles: number; runs: number; heat: number }
/** a routine: from its label (null: none before it, the program's first code) to the next; its cycles, the
 *  instructions it ran, the JSRs to it */
export interface ProfileRoutine { addr: Addr; name: string | null; file: string | null; line: number | null; cycles: number; runs: number; calls: number }

export interface ProfileSummary {
  /** all the cycles counted, and those of the program's own code, the KERNAL's ROM, BASIC's and other code */
  total: number; own: number; kernal: number; basic: number; other: number;
  /** the lines that ran, the hottest first */
  lines: ProfileLine[];
  /** the routines that ran, the hottest first */
  routines: ProfileRoutine[];
  /** each file's lines that ran, by line number (the editor's margin) */
  byFile: Map<string, Map<number, ProfileLine>>;
}

/** what a profile is summed up by: whose line each byte's is, the bytes that are the program's, and its labels (an
 *  Assembler's check is one; the re-assembler makes one of its listing, reasm-debug.ts) */
export interface ProfiledProgram {
  files: AsmCheck['files'];
  fileOf: AsmCheck['fileOf'];
  asm: Pick<AsmCheck['asm'], 'written' | 'lines'>;
  check: Pick<AsmCheck['check'], 'labels'>;
}

/** The profile `p` of a run of the program `c`, by line and by routine. */
export function asmProfile(c: ProfiledProgram, p: Profile): ProfileSummary {
  const byFile = new Map<string, Map<number, ProfileLine>>();
  const lines: ProfileLine[] = [];
  let own = 0;
  // the program's labels in order (a routine runs from one to the next)
  const labels = [...c.check.labels].filter(([a]) => a >= 0 && a < c.asm.written.length && c.asm.written[a]).sort((x, y) => x[0] - y[0]);
  const routineAt = (a: Addr): number => {
    let lo = 0, hi = labels.length - 1, k = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (labels[mid][0] <= a) { k = mid; lo = mid + 1; } else hi = mid - 1; }
    return k;
  };
  const routines = new Map<number, ProfileRoutine>();
  const where = (a: Addr) => { const f = c.fileOf[a], l = c.asm.lines[a]; return f && l ? { file: c.files[f - 1], line: l } : null; };
  for (let a = 0; a < p.cycles.length; a++) {
    const cy = p.cycles[a];
    if (!cy && !p.runs[a]) continue;
    own += cy;
    const w = where(a);
    if (w) {
      let m = byFile.get(w.file);
      if (!m) byFile.set(w.file, m = new Map());
      const l = m.get(w.line);
      if (l) { l.cycles += cy; l.runs = Math.max(l.runs, p.runs[a]); }
      else { const nl = { file: w.file, line: w.line, cycles: cy, runs: p.runs[a], heat: 0 }; m.set(w.line, nl); lines.push(nl); }
    }
    const k = routineAt(a);
    let r = routines.get(k);
    if (!r) {
      const at = k >= 0 ? labels[k][0] : a, lw = where(at);
      r = { addr: at, name: k >= 0 ? labels[k][1] : null, file: lw?.file ?? null, line: lw?.line ?? null, cycles: 0, runs: 0, calls: p.calls[at] };
      routines.set(k, r);
    }
    r.cycles += cy; r.runs += p.runs[a];
  }
  // the heat: the hottest line 8, the rest by the square root of their share of it (so that cooler lines still show)
  const most = lines.reduce((x, l) => Math.max(x, l.cycles), 0);
  for (const l of lines) l.heat = most ? Math.max(1, Math.min(8, Math.ceil(8 * Math.sqrt(l.cycles / most)))) : 1;
  lines.sort((x, y) => y.cycles - x.cycles || x.file.localeCompare(y.file) || x.line - y.line);
  return {
    total: p.total, own, kernal: p.kernal, basic: p.basic, other: p.other,
    lines, routines: [...routines.values()].sort((x, y) => y.cycles - x.cycles || x.addr - y.addr), byFile,
  };
}

/** a share of the time in words: `12.3%`, `<0.1%` */
export const profileShare = (cycles: number, total: number): string => {
  if (!total || !cycles) return '0%';
  const pc = (cycles / total) * 100;
  return pc < 0.1 ? '<0.1%' : `${pc < 10 ? pc.toFixed(1) : Math.round(pc)}%`;
};
